-- One transaction-scoped write conflict per employee covers overlapping date
-- ranges without expanding a multi-year request into daily lock rows.
create schema attendance_private;
revoke all on schema attendance_private from public;
create table attendance_private.employee_guards (
  user_id uuid primary key references public.profiles(id) on delete cascade
);

create function attendance_private.lock_employee(p_user uuid) returns void
language sql volatile set search_path = '' as $$
  -- Cascading account deletion can remove the profile before its leaves.
  -- Skip guard creation for that deleted user; the FK cleans up its guard.
  insert into attendance_private.employee_guards (user_id)
  select p.id from public.profiles p where p.id = p_user
  on conflict (user_id) do update set user_id = excluded.user_id;
$$;

-- An actual tuple update makes a waiter with an older repeatable-read or
-- serializable snapshot fail with 40001. Under READ COMMITTED the volatile
-- RPC reads approved coverage in a new statement after acquiring the guard.
create function attendance_private.lock_leave_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  for v_user in
    select distinct id from unnest(array[
      case when tg_op <> 'INSERT' then old.user_id end,
      case when tg_op <> 'DELETE' then new.user_id end
    ]) as users(id) where id is not null order by id
  loop
    perform attendance_private.lock_employee(v_user);
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on all functions in schema attendance_private from public;
create trigger lock_leave_attendance before insert or update or delete on public.leave_requests
for each row execute function attendance_private.lock_leave_write();

create or replace function public.record_attendance(p_latitude double precision, p_longitude double precision, p_photo_url text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_date date := (v_now at time zone 'Asia/Jakarta')::date;
  v_minutes integer := extract(hour from v_now at time zone 'Asia/Jakarta')::integer * 60
    + extract(minute from v_now at time zone 'Asia/Jakarta')::integer;
  v_morning boolean;
  v_afternoon boolean;
  v_slot integer;
  v_status public.slot_status;
  v_late_minutes integer := 0;
  v_recorded timestamptz;
begin
  if v_user is null or public.current_user_role() is distinct from 'employee'::public.user_role then
    raise exception 'attendance_employee_only' using errcode = '42501';
  end if;
  perform attendance_private.lock_employee(v_user);
  select bool_or(l.duration = 'full_day' or l.session = 'morning'),
         bool_or(l.duration = 'full_day' or l.session = 'afternoon')
    into v_morning, v_afternoon
    from public.leave_requests l
    where l.user_id = v_user and l.status = 'approved'
      and v_date between l.start_date and l.end_date;
  if (v_morning and v_afternoon) or (v_morning and v_minutes between 300 and 689)
      or (v_afternoon and v_minutes > 750) then
    raise exception 'attendance_exempt_approved_leave' using errcode = '23514';
  end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90
    or p_longitude not between -180 and 180 then
    raise exception 'invalid_coordinates' using errcode = '22023';
  end if;
  if p_photo_url is null or p_photo_url !~
    ('^https://res[.]cloudinary[.]com/[^/]+/image/upload/(v[0-9]+/)?absensi/' || v_user::text || '/[^/?#]+$') then
    raise exception 'invalid_photo_url' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.company_locations c
    where c.is_active
      and 2 * 6371000 * asin(sqrt(least(1::double precision,
        power(sin(radians(p_latitude - c.latitude) / 2), 2)
        + cos(radians(c.latitude)) * cos(radians(p_latitude))
        * power(sin(radians(p_longitude - c.longitude) / 2), 2)
      ))) <= c.radius_meters
  ) then
    raise exception 'outside_geofence' using errcode = '22023';
  end if;

  -- Minute buckets include every second and fractional second in the minute.
  -- No slot exists before 05:00 WIB; later windows are contiguous.
  if v_minutes < 300 then
    raise exception 'attendance_outside_window' using errcode = '23514';
  end if;

  v_slot := case when v_morning and v_minutes between 690 and 870 then 3
    when v_afternoon and v_minutes between 571 and 750 then 2
    when v_minutes <= 570 then 1 when v_minutes <= 735 then 2
    when v_minutes <= 870 then 3 else 4 end;
  v_status := case
    when v_slot = 1 then case when v_minutes <= 460 then 'on_time' else 'late' end
    when v_slot = 2 then case when v_minutes < 720 then 'early_out' else 'on_time' end
    when v_slot = 3 then case when v_minutes <= 790 then 'on_time' else 'late' end
    else case when v_minutes < 990 then 'early_out' when v_minutes > 990 then 'overtime' else 'on_time' end
  end::public.slot_status;

  -- Count completed minutes from the original target, not the grace cutoff.
  if v_status = 'late' then
    v_late_minutes := v_minutes - case when v_slot = 1 then 450 else 780 end;
  end if;

  insert into public.attendances (user_id, date) values (v_user, v_date)
    on conflict (user_id, date) do nothing;
  execute format(
    'update public.attendances set slot_%1$s_time = $1, slot_%1$s_photo_url = $2, slot_%1$s_lat = $3, slot_%1$s_lng = $4, slot_%1$s_status = $5, updated_at = $1 where user_id = $6 and date = $7 and slot_%1$s_time is null returning slot_%1$s_time',
    v_slot
  ) into v_recorded using v_now, p_photo_url, p_latitude, p_longitude, v_status, v_user, v_date;
  if v_recorded is null then
    raise exception 'attendance_slot_already_recorded' using errcode = '23514';
  end if;
  return jsonb_build_object('slot', v_slot, 'time', v_recorded,
    'status', v_status, 'late_minutes', v_late_minutes);
end;
$$;

revoke all on function public.record_attendance(double precision, double precision, text) from public;
grant execute on function public.record_attendance(double precision, double precision, text) to authenticated;
