-- Allow exactly the dedicated sandbox activation transition. Ordinary
-- dispatch still cannot enter a scheduled order; no payment is implied.
CREATE UNIQUE INDEX planned_sandbox_started_once ON order_events(order_id)
  WHERE type='planned_sandbox_started';
CREATE UNIQUE INDEX planned_sandbox_cancelled_once ON order_events(order_id)
  WHERE type='planned_sandbox_cancelled';

CREATE OR REPLACE FUNCTION guard_unreleased_scheduled_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.status='scheduled' OR NEW.status='scheduled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status='scheduled' AND NEW.status='accepted' AND NEW.accepted_at IS NOT NULL
       AND NEW.performer_id=OLD.performer_id AND NEW.client_id=OLD.client_id
       AND NEW.dispatch_started_at IS NULL AND NOT NEW.is_sos
       AND planned_order_schedule_matches(OLD.id)
       AND EXISTS (
         SELECT 1 FROM planned_order_schedules s
         JOIN performer_time_reservation_events c ON c.reservation_id=s.reservation_id
           AND c.actor_id=OLD.client_id AND c.event_type='planned_sandbox_confirmed'
           AND c.details->>'orderId'=OLD.id::text
         JOIN order_events e ON e.order_id=OLD.id AND e.type='planned_sandbox_started'
           AND e.actor_id IS NULL AND e.created_at=NEW.accepted_at
         WHERE s.order_id=OLD.id AND NEW.accepted_at>=s.activation_at AND NEW.accepted_at<s.work_starts_at
       ) THEN
      RETURN NEW;
    END IF;
    IF OLD.status='scheduled' AND NEW.status='cancelled' AND NEW.cancelled_at IS NOT NULL
       AND NEW.cancelled_by=OLD.client_id AND NEW.performer_id=OLD.performer_id
       AND NEW.client_id=OLD.client_id AND NEW.accepted_at IS NULL
       AND NEW.dispatch_started_at IS NULL AND NOT NEW.is_sos
       AND planned_order_schedule_matches(OLD.id)
       AND EXISTS (
         SELECT 1 FROM planned_order_schedules s
         JOIN performer_time_reservation_events c ON c.reservation_id=s.reservation_id
           AND c.actor_id=OLD.client_id AND c.event_type='planned_sandbox_confirmed'
           AND c.details->>'orderId'=OLD.id::text
         JOIN order_events e ON e.order_id=OLD.id AND e.type='planned_sandbox_cancelled'
           AND e.actor_id=OLD.client_id AND e.created_at=NEW.cancelled_at
           AND e.data->>'reason'=NEW.cancel_reason
         WHERE s.order_id=OLD.id AND NOT EXISTS (SELECT 1 FROM performer_time_reservations extra
           WHERE extra.order_id=OLD.id AND extra.id<>s.reservation_id AND extra.status IN ('proposed','selected','confirmed'))
       ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'scheduled order lifecycle is not released' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
