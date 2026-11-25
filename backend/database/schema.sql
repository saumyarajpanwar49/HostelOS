-- HostelOS PostgreSQL Relational Database Schema
-- 13 Core Normalized Tables + Session Store Table

-- 1. Users (Authentication & RBAC)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE,
  phone VARCHAR(30),
  password_hash VARCHAR(255),
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('Admin', 'Student')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
  mobile_verified_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (role <> 'Admin' OR (email IS NOT NULL AND password_hash IS NOT NULL))
);

-- 2. Rooms
CREATE TABLE IF NOT EXISTS rooms (
  id SERIAL PRIMARY KEY,
  room_number VARCHAR(30) NOT NULL UNIQUE,
  block VARCHAR(20) NOT NULL DEFAULT 'A',
  floor INTEGER NOT NULL DEFAULT 1 CHECK (floor >= 0 AND floor <= 50),
  type VARCHAR(30) NOT NULL CHECK (type IN ('Single', 'Double', 'Triple', 'Dormitory')),
  capacity INTEGER NOT NULL CHECK (capacity >= 1 AND capacity <= 20),
  status VARCHAR(30) NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'Partially Occupied', 'Occupied', 'Maintenance')),
  price_per_sem NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (price_per_sem >= 0),
  amenities TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Beds (Normalized individual beds per room)
CREATE TABLE IF NOT EXISTS beds (
  id SERIAL PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  bed_number INTEGER NOT NULL CHECK (bed_number >= 1),
  bed_label VARCHAR(30) NOT NULL,
  is_occupied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (room_id, bed_number)
);

-- 4. Students
CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  roll_no VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255) UNIQUE,
  phone VARCHAR(30) DEFAULT '',
  gender VARCHAR(20) NOT NULL DEFAULT 'Other' CHECK (gender IN ('Male', 'Female', 'Other')),
  dob DATE,
  blood_group VARCHAR(10) DEFAULT '',
  course VARCHAR(150) DEFAULT '',
  year VARCHAR(50) DEFAULT '1st Year',
  address TEXT DEFAULT '',
  guardian_name VARCHAR(150) DEFAULT '',
  guardian_relation VARCHAR(50) DEFAULT 'Father',
  guardian_phone VARCHAR(30) DEFAULT '',
  admission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Suspended', 'Graduated')),
  portal_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  avatar VARCHAR(10) DEFAULT 'ST',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Room Allocations (History + Active Allocation enforced via partial unique indexes)
CREATE TABLE IF NOT EXISTS room_allocations (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  bed_id INTEGER NOT NULL REFERENCES beds(id) ON DELETE RESTRICT,
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  vacated_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce that one student can have at most one active allocation, and one bed at most one active occupant
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_student_allocation
  ON room_allocations(student_id)
  WHERE is_active = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_bed_allocation
  ON room_allocations(bed_id)
  WHERE is_active = TRUE;

-- 6. Mess Menus
CREATE TABLE IF NOT EXISTS mess_menus (
  id SERIAL PRIMARY KEY,
  day_of_week VARCHAR(15) NOT NULL CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')),
  meal_type VARCHAR(20) NOT NULL CHECK (meal_type IN ('Breakfast', 'Lunch', 'Snacks', 'Dinner')),
  items TEXT NOT NULL,
  special_tag VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (day_of_week, meal_type)
);

-- 7. Mess Attendance
CREATE TABLE IF NOT EXISTS mess_attendance (
  id SERIAL PRIMARY KEY,
  attendance_date DATE NOT NULL,
  meal_type VARCHAR(20) NOT NULL CHECK (meal_type IN ('Breakfast', 'Lunch', 'Snacks', 'Dinner')),
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL CHECK (status IN ('Present', 'Absent')),
  marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (attendance_date, meal_type, student_id)
);

-- 8. Invoices
CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  invoice_no VARCHAR(50) NOT NULL UNIQUE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  fee_type VARCHAR(150) NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount > 0),
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= total_amount),
  balance NUMERIC(12, 2) GENERATED ALWAYS AS (total_amount - paid_amount) STORED,
  due_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Partial', 'Paid', 'Overdue')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Payments
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  method VARCHAR(50) NOT NULL CHECK (method IN ('Cash', 'UPI', 'Bank Transfer', 'Card')),
  transaction_id VARCHAR(100) DEFAULT '',
  notes TEXT DEFAULT '',
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Visitors
CREATE TABLE IF NOT EXISTS visitors (
  id SERIAL PRIMARY KEY,
  visitor_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  relation VARCHAR(80) DEFAULT 'Relative',
  purpose TEXT DEFAULT 'Personal Visit',
  id_proof VARCHAR(150) DEFAULT 'ID Verified',
  check_in_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_out_time TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'In Campus' CHECK (status IN ('In Campus', 'Checked Out')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (check_out_time IS NULL OR check_out_time >= check_in_time)
);

-- 11. Complaints
CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  ticket_no VARCHAR(50) NOT NULL UNIQUE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  category VARCHAR(80) NOT NULL DEFAULT 'General',
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  priority VARCHAR(20) NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Resolved', 'Rejected')),
  assigned_to VARCHAR(150) NOT NULL DEFAULT 'Unassigned',
  resolution_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Complaint Updates (Audit Trail for Complaint Workflow)
CREATE TABLE IF NOT EXISTS complaint_updates (
  id SERIAL PRIMARY KEY,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  previous_status VARCHAR(20),
  new_status VARCHAR(20) NOT NULL CHECK (new_status IN ('Pending', 'In Progress', 'Resolved', 'Rejected')),
  assigned_to VARCHAR(150) DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Activity Logs
CREATE TABLE IF NOT EXISTS activity_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  icon VARCHAR(30) DEFAULT 'info',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Express Session Storage Table (PostgreSQL backed via pg)
CREATE TABLE IF NOT EXISTS user_sessions (
  sid VARCHAR(255) PRIMARY KEY,
  sess JSONB NOT NULL,
  expire TIMESTAMPTZ NOT NULL
);

-- 15. Email OTP Tokens (Hashed 6-digit single-use OTPs, cooldown & brute-force lockout)
CREATE TABLE IF NOT EXISTS otp_tokens (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  purpose VARCHAR(20) NOT NULL CHECK (purpose IN ('signup', 'login')),
  otp_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0 AND failed_attempts <= 5),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  expires_at TIMESTAMPTZ NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  consumed_at TIMESTAMPTZ,
  invalidated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for query performance
CREATE INDEX IF NOT EXISTS idx_users_email ON users(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_students_roll_no ON students(LOWER(roll_no));
CREATE INDEX IF NOT EXISTS idx_students_status ON students(status);
CREATE INDEX IF NOT EXISTS idx_beds_room_id ON beds(room_id);
CREATE INDEX IF NOT EXISTS idx_allocations_room_id ON room_allocations(room_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_mess_attendance_date_meal ON mess_attendance(attendance_date, meal_type);
CREATE INDEX IF NOT EXISTS idx_mess_attendance_student ON mess_attendance(student_id);
CREATE INDEX IF NOT EXISTS idx_invoices_student_id ON invoices(student_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_visitors_student_id ON visitors(student_id);
CREATE INDEX IF NOT EXISTS idx_visitors_status ON visitors(status);
CREATE INDEX IF NOT EXISTS idx_complaints_student_id ON complaints(student_id);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
CREATE INDEX IF NOT EXISTS idx_complaint_updates_complaint_id ON complaint_updates(complaint_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expire ON user_sessions(expire);
CREATE INDEX IF NOT EXISTS idx_otp_tokens_student_purpose ON otp_tokens(student_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_tokens_active ON otp_tokens(student_id, purpose) WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_otp_tokens_expires ON otp_tokens(expires_at);

