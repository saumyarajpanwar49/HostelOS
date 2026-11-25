-- HostelOS Sample Operational Seed Data (Idempotent)
-- Note: Admin and user passwords are NEVER stored in SQL files.
-- Run `npm run seed:admin` or `npm run db:setup` to create the Admin account securely from environment variables.

BEGIN;

-- 1. Seed Rooms
INSERT INTO rooms (room_number, block, floor, type, capacity, status, price_per_sem, amenities)
VALUES
  ('101', 'A', 1, 'Double', 2, 'Occupied', 25000, ARRAY['Attached Bathroom', 'Balcony', 'Wi-Fi']),
  ('102', 'A', 1, 'Double', 2, 'Partially Occupied', 25000, ARRAY['Attached Bathroom', 'Wi-Fi']),
  ('103', 'A', 1, 'Single', 1, 'Occupied', 40000, ARRAY['Attached Bathroom', 'AC', 'Study Table', 'Wi-Fi']),
  ('104', 'A', 1, 'Triple', 3, 'Partially Occupied', 20000, ARRAY['Wi-Fi', 'Balcony']),
  ('201', 'B', 2, 'Double', 2, 'Available', 24000, ARRAY['Attached Bathroom', 'Wi-Fi']),
  ('202', 'B', 2, 'Single', 1, 'Available', 38000, ARRAY['AC', 'Wi-Fi']),
  ('203', 'B', 2, 'Triple', 3, 'Available', 20000, ARRAY['Wi-Fi']),
  ('301', 'C', 3, 'Dormitory', 4, 'Maintenance', 15000, ARRAY['Wi-Fi', 'Common Bath'])
ON CONFLICT (room_number) DO NOTHING;

-- 2. Seed Beds for each room based on capacity
INSERT INTO beds (room_id, bed_number, bed_label, is_occupied)
SELECT r.id, gs.n, 'Bed ' || gs.n, FALSE
FROM rooms r
CROSS JOIN LATERAL generate_series(1, r.capacity) AS gs(n)
ON CONFLICT (room_id, bed_number) DO NOTHING;

-- 3. Seed Students
INSERT INTO students (
  roll_no, name, email, phone, gender, dob, blood_group, course, year,
  address, guardian_name, guardian_relation, guardian_phone, admission_date, status, avatar
)
VALUES
  ('HOS-2026-001', 'Aarav Sharma', 'aarav.sharma@example.edu', '+91 98765 43210', 'Male', '2004-05-14', 'B+', 'Computer Science', '3rd Year',
   '14/B Green Park, New Delhi', 'Rajesh Sharma', 'Father', '+91 98765 43211', '2024-08-01', 'Active', 'AS'),
  ('HOS-2026-002', 'Vihaan Patel', 'vihaan.patel@example.edu', '+91 98234 56789', 'Male', '2004-09-22', 'O+', 'Information Technology', '3rd Year',
   '78 Sunrise Colony, Ahmedabad', 'Sanjay Patel', 'Father', '+91 98234 56780', '2024-08-01', 'Active', 'VP'),
  ('HOS-2026-003', 'Ananya Verma', 'ananya.v@example.edu', '+91 97123 45678', 'Female', '2005-02-18', 'A+', 'Electronics & Comm.', '2nd Year',
   '52 Lakeview Heights, Bengaluru', 'Sunita Verma', 'Mother', '+91 97123 45670', '2025-01-10', 'Active', 'AV'),
  ('HOS-2026-004', 'Kabir Mehta', 'kabir.mehta@example.edu', '+91 99345 67890', 'Male', '2003-11-05', 'AB+', 'Mechanical Engineering', '4th Year',
   '22 Civil Lines, Jaipur', 'Vikram Mehta', 'Father', '+91 99345 67899', '2023-07-20', 'Active', 'KM'),
  ('HOS-2026-005', 'Diya Nair', 'diya.nair@example.edu', '+91 98450 12345', 'Female', '2005-07-30', 'O-', 'Civil Engineering', '1st Year',
   '10 Rose Gardens, Kochi', 'K. Nair', 'Father', '+91 98450 12340', '2025-08-15', 'Active', 'DN'),
  ('HOS-2026-006', 'Rohan Gupta', 'rohan.g@example.edu', '+91 98980 98980', 'Male', '2004-12-12', 'B+', 'Electrical Engineering', '2nd Year',
   '90 Model Town, Chandigarh', 'Manoj Gupta', 'Father', '+91 98980 98981', '2024-09-01', 'Active', 'RG')
ON CONFLICT (roll_no) DO NOTHING;

-- 4. Seed Active Room Allocations (if student has no active allocation yet)
DO $$
DECLARE
  v_pairs RECORD;
  v_stu_id INTEGER;
  v_room_id INTEGER;
  v_bed_id INTEGER;
BEGIN
  FOR v_pairs IN
    SELECT * FROM (VALUES
      ('HOS-2026-001', '101', 1),
      ('HOS-2026-002', '101', 2),
      ('HOS-2026-003', '102', 1),
      ('HOS-2026-004', '103', 1),
      ('HOS-2026-005', '104', 1),
      ('HOS-2026-006', '104', 2)
    ) AS t(roll_no, room_no, bed_no)
  LOOP
    SELECT id INTO v_stu_id FROM students WHERE roll_no = v_pairs.roll_no;
    SELECT id INTO v_room_id FROM rooms WHERE room_number = v_pairs.room_no;
    SELECT id INTO v_bed_id FROM beds WHERE room_id = v_room_id AND bed_number = v_pairs.bed_no;

    IF v_stu_id IS NOT NULL AND v_bed_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM room_allocations WHERE student_id = v_stu_id AND is_active = TRUE)
         AND NOT EXISTS (SELECT 1 FROM room_allocations WHERE bed_id = v_bed_id AND is_active = TRUE) THEN
        INSERT INTO room_allocations (student_id, room_id, bed_id, is_active, notes)
        VALUES (v_stu_id, v_room_id, v_bed_id, TRUE, 'Initial seed allocation');
        UPDATE beds SET is_occupied = TRUE WHERE id = v_bed_id;
      END IF;
    END IF;
  END LOOP;
END $$;

-- 5. Seed Weekly Mess Menu (28 slots)
INSERT INTO mess_menus (day_of_week, meal_type, items, special_tag)
VALUES
  ('Monday', 'Breakfast', 'Idli, Sambar, Coconut Chutney, Boiled Eggs, Tea/Coffee', 'South Indian'),
  ('Monday', 'Lunch', 'Steamed Basmati Rice, Dal Tadka, Paneer Butter Masala, Roti, Salad', 'Vegetarian'),
  ('Monday', 'Snacks', 'Vegetable Samosa, Mint Chutney, Masala Chai', 'Crispy Snack'),
  ('Monday', 'Dinner', 'Jeera Rice, Yellow Dal, Aloo Gobi, Chapati, Gulab Jamun', 'Special Dessert'),
  ('Tuesday', 'Breakfast', 'Aloo Paratha, Curd, Pickle, Fresh Fruits, Tea/Coffee', 'North Indian'),
  ('Tuesday', 'Lunch', 'Rajma Masala, Steamed Rice, Mix Veg, Phulka, Boondi Raita', 'Protein Rich'),
  ('Tuesday', 'Snacks', 'Bread Pakora, Green Chutney, Tea/Coffee', 'Evening Snack'),
  ('Tuesday', 'Dinner', 'Veg Biryani or Chicken Biryani, Mirchi Ka Salan, Raita', 'Biryani Night'),
  ('Wednesday', 'Breakfast', 'Poha, Sev, Boiled Sprouts, Banana, Milk/Tea', 'Healthy'),
  ('Wednesday', 'Lunch', 'Kadhi Pakora, Rice, Bhindi Masala, Roti, Salad', 'Vegetarian'),
  ('Wednesday', 'Snacks', 'Pani Puri / Bhel Puri, Tea', 'Street Food'),
  ('Wednesday', 'Dinner', 'Egg Curry / Malai Kofta, Rice, Tandoori Roti, Kheer', 'Dessert Night'),
  ('Thursday', 'Breakfast', 'Masala Dosa, Tomato Chutney, Sambar, Filter Coffee', 'South Indian'),
  ('Thursday', 'Lunch', 'Chole Bhature, Steamed Rice, Dal Makhani, Pickle', 'Punjabi Special'),
  ('Thursday', 'Snacks', 'Corn Chaat, Cookies, Lemon Tea', 'Light Snack'),
  ('Thursday', 'Dinner', 'Fried Rice, Veg Manchurian, Hakka Noodles', 'Indo-Chinese'),
  ('Friday', 'Breakfast', 'Upma, Coconut Chutney, Boiled Eggs, Tea', 'High Fiber'),
  ('Friday', 'Lunch', 'Dal Fry, Jeera Rice, Baingan Bharta, Chapati, Salad', 'Homestyle'),
  ('Friday', 'Snacks', 'Grilled Sandwiches, Chips, Cold Coffee', 'Cafe Style'),
  ('Friday', 'Dinner', 'Butter Chicken / Shahi Paneer, Garlic Naan, Pulao, Ice Cream', 'Weekend Feast'),
  ('Saturday', 'Breakfast', 'Puri Bhaji, Halwa, Tea/Coffee', 'Traditional'),
  ('Saturday', 'Lunch', 'Khichdi, Kadhi, Papad, Aloo Chokha, Curd', 'Comfort Food'),
  ('Saturday', 'Snacks', 'Veg Cutlets, Tomato Sauce, Tea', 'Crispy'),
  ('Saturday', 'Dinner', 'Dal Tadka, Rice, Mix Veg Curry, Roti, Fruit Custard', 'Dinner'),
  ('Sunday', 'Breakfast', 'Chole Kulche, Sweet Lassi, Fresh Seasonal Fruit', 'Sunday Brunch'),
  ('Sunday', 'Lunch', 'Special Thali: Paneer Lababdar, Dal Makhani, Pulao, Naan, Sweet', 'Grand Feast'),
  ('Sunday', 'Snacks', 'French Fries, Dip, Hot Cocoa', 'Fun Snacks'),
  ('Sunday', 'Dinner', 'Light Khichdi, Tomato Soup, Garlic Bread, Fresh Salad', 'Light Meal')
ON CONFLICT (day_of_week, meal_type) DO NOTHING;

-- 6. Seed Mess Attendance for Current Date
INSERT INTO mess_attendance (attendance_date, meal_type, student_id, status)
SELECT CURRENT_DATE, m.meal_type, s.id, m.att_status
FROM (VALUES
  ('HOS-2026-001', 'Breakfast', 'Present'),
  ('HOS-2026-002', 'Breakfast', 'Present'),
  ('HOS-2026-003', 'Breakfast', 'Absent'),
  ('HOS-2026-004', 'Breakfast', 'Present'),
  ('HOS-2026-005', 'Breakfast', 'Present'),
  ('HOS-2026-006', 'Breakfast', 'Present'),
  ('HOS-2026-001', 'Lunch', 'Present'),
  ('HOS-2026-002', 'Lunch', 'Present'),
  ('HOS-2026-003', 'Lunch', 'Present'),
  ('HOS-2026-004', 'Lunch', 'Absent')
) AS m(roll_no, meal_type, att_status)
JOIN students s ON s.roll_no = m.roll_no
ON CONFLICT (attendance_date, meal_type, student_id) DO NOTHING;

-- 7. Seed Invoices & Payments
INSERT INTO invoices (invoice_no, student_id, fee_type, total_amount, paid_amount, due_date, status)
SELECT inv.invoice_no, s.id, inv.fee_type, inv.total_amount, inv.paid_amount, inv.due_date::DATE, inv.status
FROM (VALUES
  ('INV-2026-001', 'HOS-2026-001', 'Semester Hostel & Mess Fee', 35000, 35000, '2026-09-15', 'Paid'),
  ('INV-2026-002', 'HOS-2026-002', 'Semester Hostel & Mess Fee', 35000, 20000, '2026-10-01', 'Partial'),
  ('INV-2026-003', 'HOS-2026-003', 'Semester Hostel & Mess Fee', 35000, 35000, '2026-09-15', 'Paid'),
  ('INV-2026-004', 'HOS-2026-004', 'Semester Hostel & Mess Fee', 50000, 0, '2026-10-15', 'Overdue'),
  ('INV-2026-005', 'HOS-2026-005', 'Semester Hostel & Mess Fee', 30000, 15000, '2026-12-01', 'Partial'),
  ('INV-2026-006', 'HOS-2026-006', 'Semester Hostel & Mess Fee', 30000, 0, '2026-11-30', 'Pending')
) AS inv(invoice_no, roll_no, fee_type, total_amount, paid_amount, due_date, status)
JOIN students s ON s.roll_no = inv.roll_no
ON CONFLICT (invoice_no) DO NOTHING;

INSERT INTO payments (invoice_id, amount, payment_date, method, transaction_id, notes)
SELECT i.id, p.amount, p.payment_date::DATE, p.method, p.transaction_id, p.notes
FROM (VALUES
  ('INV-2026-001', 35000, '2026-08-10', 'UPI', 'UPI9837428172', 'Full payment'),
  ('INV-2026-002', 20000, '2026-08-12', 'Bank Transfer', 'NEFT491823901', 'First installment'),
  ('INV-2026-003', 35000, '2026-08-14', 'Card', 'CARD12948192', 'Full online payment'),
  ('INV-2026-005', 15000, '2026-08-20', 'Cash', 'CASH-REC-01', 'Half payment at counter')
) AS p(invoice_no, amount, payment_date, method, transaction_id, notes)
JOIN invoices i ON i.invoice_no = p.invoice_no
WHERE NOT EXISTS (
  SELECT 1 FROM payments existing WHERE existing.invoice_id = i.id AND existing.transaction_id = p.transaction_id
);

-- 8. Seed Visitors (only if visitors table is empty)
INSERT INTO visitors (visitor_name, phone, student_id, relation, purpose, id_proof, check_in_time, check_out_time, status)
SELECT v.visitor_name, v.phone, s.id, v.relation, v.purpose, v.id_proof, v.check_in_time, v.check_out_time, v.status
FROM (VALUES
  ('Rajesh Sharma', '+91 98765 43211', 'HOS-2026-001', 'Father', 'Family visit & medical delivery', 'Aadhaar Card: 4819-2819-0192', NOW() - INTERVAL '3 hours', NOW() - INTERVAL '1 hour', 'Checked Out'),
  ('Sunita Verma', '+91 97123 45670', 'HOS-2026-003', 'Mother', 'Weekend meeting', 'Voter ID: ABC1928471', NOW() - INTERVAL '2 hours', NULL, 'In Campus'),
  ('Dr. Alok Nath', '+91 99887 76655', 'HOS-2026-004', 'Uncle', 'Urgent document submission', 'Driving License: DL-04-2019-029', NOW() - INTERVAL '4 hours', NOW() - INTERVAL '2 hours', 'Checked Out')
) AS v(visitor_name, phone, roll_no, relation, purpose, id_proof, check_in_time, check_out_time, status)
JOIN students s ON s.roll_no = v.roll_no
WHERE NOT EXISTS (SELECT 1 FROM visitors LIMIT 1);

-- 9. Seed Complaints & Complaint Updates
INSERT INTO complaints (ticket_no, student_id, category, title, description, priority, status, assigned_to, resolution_notes, created_at, resolved_at)
SELECT c.ticket_no, s.id, c.category, c.title, c.description, c.priority, c.status, c.assigned_to, c.resolution_notes, c.created_at::TIMESTAMPTZ, c.resolved_at::TIMESTAMPTZ
FROM (VALUES
  ('TKT-2026-101', 'HOS-2026-001', 'Electrical', 'Ceiling fan making squeaking noise in 101', 'The ceiling fan regulator and bearing make an unbearable screeching sound when turned to speed 3.', 'Medium', 'In Progress', 'Manoj (Hostel Electrician)', 'Inspection done; capacitor and bearing scheduled for replacement.', '2026-11-20T10:30:00Z', NULL),
  ('TKT-2026-102', 'HOS-2026-004', 'Plumbing', 'Bathroom tap leaking continuously', 'The water tap in room 103 attached washroom does not shut tightly, resulting in water wastage.', 'High', 'Resolved', 'Ramesh (Plumber)', 'Replaced rubber washer and tightened spindle. Issue resolved.', '2026-11-18T14:15:00Z', '2026-11-19T11:00:00Z'),
  ('TKT-2026-103', 'HOS-2026-002', 'Internet / Wi-Fi', 'Wi-Fi access point in corridor 1st Floor dropping packets', 'Signal strength is strong but high latency (400ms+) and constant disconnection during evening study hours.', 'High', 'Pending', 'Unassigned', '', '2026-11-22T19:00:00Z', NULL),
  ('TKT-2026-104', 'HOS-2026-005', 'Cleanliness', 'Corridor dustbins overflowing near Room 104', 'Dustbins outside the room have not been cleared since yesterday morning.', 'Low', 'Resolved', 'Housekeeping Team', 'Bin cleared and sanitized.', '2026-11-21T08:00:00Z', '2026-11-21T10:30:00Z')
) AS c(ticket_no, roll_no, category, title, description, priority, status, assigned_to, resolution_notes, created_at, resolved_at)
JOIN students s ON s.roll_no = c.roll_no
ON CONFLICT (ticket_no) DO NOTHING;

INSERT INTO complaint_updates (complaint_id, previous_status, new_status, assigned_to, notes, created_at)
SELECT c.id, NULL, c.status, c.assigned_to, COALESCE(NULLIF(c.resolution_notes, ''), 'Ticket logged'), c.created_at
FROM complaints c
WHERE NOT EXISTS (SELECT 1 FROM complaint_updates cu WHERE cu.complaint_id = c.id);

-- 10. Seed Activity Logs (only if empty)
INSERT INTO activity_logs (type, title, description, icon, created_at)
SELECT a.type, a.title, a.description, a.icon, a.created_at
FROM (VALUES
  ('student', 'Student Admitted', 'Diya Nair was admitted to Room 104', 'user', NOW() - INTERVAL '5 hours'),
  ('fee', 'Fee Payment Received', 'Received ₹15,000 from Diya Nair (Cash)', 'dollar', NOW() - INTERVAL '4 hours'),
  ('complaint', 'Complaint Logged', 'Vihaan Patel logged ticket TKT-2026-103 (Wi-Fi)', 'alert', NOW() - INTERVAL '2 hours'),
  ('visitor', 'Visitor Checked In', 'Sunita Verma visited student Ananya Verma', 'badge', NOW() - INTERVAL '1 hour')
) AS a(type, title, description, icon, created_at)
WHERE NOT EXISTS (SELECT 1 FROM activity_logs LIMIT 1);

COMMIT;

