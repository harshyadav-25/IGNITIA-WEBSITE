CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  venue TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (fee_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS registrations (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled')),
  ticket_code TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, event_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  registration_id BIGINT NOT NULL REFERENCES registrations(id) ON DELETE RESTRICT,
  razorpay_order_id TEXT NOT NULL UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL CHECK (status IN ('created', 'paid', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS registrations_user_id_idx ON registrations(user_id);
CREATE INDEX IF NOT EXISTS registrations_event_id_idx ON registrations(event_id);
CREATE INDEX IF NOT EXISTS events_starts_at_idx ON events(starts_at);

INSERT INTO events (title, slug, category, description, venue, starts_at, capacity, fee_paise)
VALUES
  (
    'Build Sprint (Demo)',
    'build-sprint-demo',
    'Tech',
    'A sample free event for testing the registration and ticket flow. Replace this with your official event details.',
    'PSIT Campus',
    NOW() + INTERVAL '30 days',
    100,
    0
  ),
  (
    'Stage Showcase (Demo)',
    'stage-showcase-demo',
    'Culture',
    'A sample event listing. Add the confirmed schedule, rules, and event description in the admin panel.',
    'PSIT Auditorium',
    NOW() + INTERVAL '31 days',
    150,
    0
  ),
  (
    'Arena Challenge (Demo)',
    'arena-challenge-demo',
    'Arena',
    'A sample paid event for trying the Razorpay test checkout. Set the real fee and capacity in the admin panel.',
    'PSIT Campus',
    NOW() + INTERVAL '32 days',
    80,
    4900
  )
ON CONFLICT (slug) DO NOTHING;
