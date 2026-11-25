const { query } = require('../config/db');
const { AppError } = require('../utils/errors');
const studentService = require('./studentService');
const roomService = require('./roomService');
const feeService = require('./feeService');
const messService = require('./messService');
const visitorService = require('./visitorService');
const complaintService = require('./complaintService');

async function getDashboardStats() {
  const [
    studentsRes,
    roomsRes,
    feesRes,
    visitorsRes,
    complaintsRes,
    todayAttRes,
    allAttRes
  ] = await Promise.all([
    query(`SELECT COUNT(*) FILTER (WHERE status = 'Active')::INT AS active_students FROM students`),
    query(`
      SELECT COUNT(*)::INT AS total_rooms,
             COALESCE(SUM(r.capacity), 0)::INT AS total_capacity,
             COALESCE(SUM(occ.cnt), 0)::INT AS occupied_beds,
             COUNT(*) FILTER (WHERE COALESCE(occ.cnt, 0) > 0)::INT AS occupied_rooms,
             COUNT(*) FILTER (WHERE COALESCE(occ.cnt, 0) = 0 AND r.status <> 'Maintenance')::INT AS available_rooms
      FROM rooms r
      LEFT JOIN (
        SELECT room_id, COUNT(*)::INT AS cnt
        FROM room_allocations
        WHERE is_active = TRUE
        GROUP BY room_id
      ) occ ON occ.room_id = r.id
    `),
    query(`
      SELECT COALESCE(SUM(total_amount), 0)::NUMERIC AS total_billed,
             COALESCE(SUM(paid_amount), 0)::NUMERIC AS total_collected,
             COALESCE(SUM(balance), 0)::NUMERIC AS pending_fees
      FROM invoices
    `),
    query(`
      SELECT COUNT(*)::INT AS total_visitors,
             COUNT(*) FILTER (WHERE status = 'In Campus')::INT AS active_visitors
      FROM visitors
    `),
    query(`
      SELECT COUNT(*)::INT AS total_complaints,
             COUNT(*) FILTER (WHERE status IN ('Pending', 'In Progress'))::INT AS active_complaints,
             COUNT(*) FILTER (WHERE status = 'Resolved')::INT AS resolved_complaints
      FROM complaints
    `),
    query(`
      SELECT COUNT(*)::INT AS total_today,
             COUNT(*) FILTER (WHERE status = 'Present')::INT AS present_today
      FROM mess_attendance
      WHERE attendance_date = CURRENT_DATE
    `),
    query(`
      SELECT COUNT(*)::INT AS total_all,
             COUNT(*) FILTER (WHERE status = 'Present')::INT AS present_all
      FROM mess_attendance
    `)
  ]);

  const r = roomsRes.rows[0];
  const f = feesRes.rows[0];
  const v = visitorsRes.rows[0];
  const c = complaintsRes.rows[0];
  const ta = todayAttRes.rows[0];
  const aa = allAttRes.rows[0];

  const totalCapacity = Number(r.total_capacity);
  const occupiedBeds = Number(r.occupied_beds);
  const availableBeds = Math.max(0, totalCapacity - occupiedBeds);
  const occupancyPercentage = totalCapacity > 0 ? Math.round((occupiedBeds / totalCapacity) * 100) : 0;

  let attendanceRate = 0;
  if (ta.total_today > 0) {
    attendanceRate = Math.round((ta.present_today / ta.total_today) * 100);
  } else if (aa.total_all > 0) {
    attendanceRate = Math.round((aa.present_all / aa.total_all) * 100);
  }

  return {
    totalStudents: Number(studentsRes.rows[0].active_students),
    totalRooms: Number(r.total_rooms),
    occupiedRoomsCount: Number(r.occupied_rooms),
    availableRoomsCount: Number(r.available_rooms),
    totalCapacity,
    occupiedBeds,
    availableBeds,
    occupancyPercentage,
    totalFeesBilled: Number(f.total_billed),
    totalFeesCollected: Number(f.total_collected),
    pendingFees: Number(f.pending_fees),
    totalVisitors: Number(v.total_visitors),
    activeVisitors: Number(v.active_visitors),
    activeComplaints: Number(c.active_complaints),
    resolvedComplaints: Number(c.resolved_complaints),
    totalComplaints: Number(c.total_complaints),
    attendanceRate,
    todayPresentCount: Number(ta.present_today),
    todayAttendanceCount: Number(ta.total_today)
  };
}

async function getActivities(limit = 10) {
  const safeLimit = Math.max(1, Math.min(parseInt(limit, 10) || 10, 50));
  const res = await query(
    `SELECT id, type, title, description, icon, created_at AS timestamp
     FROM activity_logs
     ORDER BY created_at DESC, id DESC
     LIMIT $1`,
    [safeLimit]
  );
  return res.rows;
}

async function getStudentDashboardSummary(studentId) {
  const student = await studentService.getStudentById(studentId, true);
  const roomAllocation = await roomService.getMyRoomAllocation(studentId);
  const menus = await messService.getMenus();
  const fees = await feeService.getFees({ studentId });
  const complaints = await complaintService.getComplaints({ studentId });
  const attendance = await messService.getAttendance({ studentId });

  const totalBilled = fees.reduce((acc, f) => acc + f.totalAmount, 0);
  const totalPaid = fees.reduce((acc, f) => acc + f.paidAmount, 0);
  const totalPending = fees.reduce((acc, f) => acc + f.balance, 0);

  return {
    student,
    roomAllocation,
    feesSummary: { totalBilled, totalPaid, totalPending, invoiceCount: fees.length },
    complaintsSummary: {
      total: complaints.length,
      active: complaints.filter((c) => c.status === 'Pending' || c.status === 'In Progress').length,
      resolved: complaints.filter((c) => c.status === 'Resolved').length
    },
    recentComplaints: complaints.slice(0, 5),
    recentAttendance: attendance.slice(0, 8),
    menusCount: menus.length
  };
}

async function generateReport(type, filters = {}) {
  const { startDate = '', endDate = '', q = '' } = filters;

  const matchesSearch = (item) => {
    if (!q) return true;
    return JSON.stringify(item).toLowerCase().includes(q.trim().toLowerCase());
  };

  const inDateRange = (dateStr) => {
    if (!startDate && !endDate) return true;
    if (!dateStr) return true;
    const d = String(dateStr).slice(0, 10);
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  };

  switch (type) {
    case 'students': {
      const rows = (await studentService.getStudents()).filter((s) => inDateRange(s.admissionDate) && matchesSearch(s));
      return { type, records: rows };
    }
    case 'occupancy': {
      const rows = (await roomService.getRooms()).filter(matchesSearch);
      return { type, records: rows };
    }
    case 'available_rooms': {
      const rows = (await roomService.getRooms({ available: 'true' })).filter(matchesSearch);
      return { type, records: rows };
    }
    case 'fee_collection': {
      const fees = await feeService.getFees();
      const allPayments = [];
      for (const f of fees) {
        for (const p of f.payments || []) {
          allPayments.push({
            invoiceNo: f.invoiceNo,
            studentName: f.studentName,
            studentRoll: f.studentRoll,
            amount: p.amount,
            date: p.date,
            method: p.method,
            transactionId: p.transactionId
          });
        }
      }
      const rows = allPayments.filter((p) => inDateRange(p.date) && matchesSearch(p));
      return { type, records: rows };
    }
    case 'pending_fees': {
      const fees = (await feeService.getFees()).filter((f) => f.balance > 0);
      const rows = fees.filter((f) => inDateRange(f.dueDate) && matchesSearch(f));
      return { type, records: rows };
    }
    case 'mess': {
      const attendance = await messService.getAttendance();
      const rows = attendance.filter((a) => inDateRange(a.date) && matchesSearch(a));
      return { type, records: rows };
    }
    case 'visitors': {
      const visitors = await visitorService.getVisitors();
      const rows = visitors.filter((v) => inDateRange(v.checkInTime) && matchesSearch(v));
      return { type, records: rows };
    }
    case 'complaints': {
      const complaints = await complaintService.getComplaints();
      const rows = complaints.filter((c) => inDateRange(c.createdAt) && matchesSearch(c));
      return { type, records: rows };
    }
    default:
      throw new AppError(`Unknown report type: ${type}`, 400);
  }
}

module.exports = {
  getDashboardStats,
  getActivities,
  getStudentDashboardSummary,
  generateReport
};

