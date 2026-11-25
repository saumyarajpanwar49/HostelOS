const complaintService = require('../services/complaintService');
const { asyncHandler, AppError } = require('../utils/errors');

const listComplaints = asyncHandler(async (req, res) => {
  const { role, studentId } = req.session.user;
  if (role === 'Student' && !studentId) {
    throw new AppError('Student profile not linked to this account.', 404);
  }

  const complaints = await complaintService.getComplaints({
    studentId: role === 'Student' ? studentId : undefined,
    status: req.query.status,
    priority: req.query.priority,
    category: req.query.category,
    q: req.query.q
  });
  res.json({ success: true, data: complaints });
});

const getComplaintById = asyncHandler(async (req, res) => {
  const complaint = await complaintService.getComplaintById(parseInt(req.params.id, 10));
  if (req.session.user.role === 'Student' && complaint.studentId !== req.session.user.studentId) {
    throw new AppError('Forbidden: You can only view your own complaints.', 403);
  }
  res.json({ success: true, data: complaint });
});

const createComplaint = asyncHandler(async (req, res) => {
  const { role, studentId, id: actorUserId } = req.session.user;

  const payload = { ...req.body };
  if (role === 'Student') {
    if (!studentId) {
      throw new AppError('Student profile not linked to this account.', 404);
    }
    // Students may only submit complaints for themselves, with default Unassigned staff
    payload.studentId = studentId;
    payload.assignedTo = 'Unassigned';
  }

  const complaint = await complaintService.createComplaint(payload, actorUserId);
  res.status(201).json({
    success: true,
    message: `Complaint ticket ${complaint.ticketNo} submitted.`,
    data: complaint
  });
});

const updateComplaint = asyncHandler(async (req, res) => {
  const complaint = await complaintService.updateComplaint(parseInt(req.params.id, 10), req.body, req.session.user.id);
  res.json({
    success: true,
    message: `Complaint ${complaint.ticketNo} updated.`,
    data: complaint
  });
});

const updateComplaintStatus = asyncHandler(async (req, res) => {
  const complaint = await complaintService.updateComplaintStatus(
    parseInt(req.params.id, 10),
    req.body,
    req.session.user.id
  );
  res.json({
    success: true,
    message: `Ticket ${complaint.ticketNo} marked as ${complaint.status}.`,
    data: complaint
  });
});

const deleteComplaint = asyncHandler(async (req, res) => {
  await complaintService.deleteComplaint(parseInt(req.params.id, 10), req.session.user.id);
  res.json({ success: true, message: 'Complaint ticket deleted.' });
});

module.exports = {
  listComplaints,
  getComplaintById,
  createComplaint,
  updateComplaint,
  updateComplaintStatus,
  deleteComplaint
};

