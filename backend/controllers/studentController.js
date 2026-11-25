const studentService = require('../services/studentService');
const authService = require('../services/authService');
const { asyncHandler, AppError } = require('../utils/errors');

const listStudents = asyncHandler(async (req, res) => {
  const students = await studentService.getStudents({
    q: req.query.q,
    status: req.query.status,
    gender: req.query.gender,
    roomNumber: req.query.roomNumber,
    roomId: req.query.roomId
  });
  res.json({ success: true, data: students });
});

const getMyProfile = asyncHandler(async (req, res) => {
  const studentId = req.session.user.studentId;
  if (!studentId) {
    throw new AppError('No student profile is linked to this user account.', 404);
  }
  const student = await studentService.getStudentById(studentId, true);
  res.json({ success: true, data: student });
});

const getStudentById = asyncHandler(async (req, res) => {
  const requestedId = parseInt(req.params.id, 10);
  const { role, studentId } = req.session.user;

  if (role === 'Student' && requestedId !== studentId) {
    throw new AppError('Forbidden: You can only view your own student profile.', 403);
  }

  const student = await studentService.getStudentById(requestedId, true);
  res.json({ success: true, data: student });
});

const createStudent = asyncHandler(async (req, res) => {
  const student = await studentService.createStudent(req.body, req.session.user.id);
  res.status(201).json({
    success: true,
    message: 'Student admitted successfully.',
    data: student
  });
});

const updateStudent = asyncHandler(async (req, res) => {
  const studentId = parseInt(req.params.id, 10);
  const student = await studentService.updateStudent(studentId, req.body, req.session.user.id);
  res.json({
    success: true,
    message: 'Student record updated successfully.',
    data: student
  });
});

const deleteStudent = asyncHandler(async (req, res) => {
  const studentId = parseInt(req.params.id, 10);
  await studentService.deleteStudent(studentId, req.session.user.id);
  res.json({
    success: true,
    message: 'Student deleted successfully.'
  });
});

const configureStudentAccount = asyncHandler(async (req, res) => {
  const studentId = parseInt(req.params.id, 10);
  const account = await authService.createOrUpdateStudentAccount(studentId, req.body, req.session.user.id);
  res.json({
    success: true,
    message: 'Student login account saved successfully.',
    data: account
  });
});

module.exports = {
  listStudents,
  getMyProfile,
  getStudentById,
  createStudent,
  updateStudent,
  deleteStudent,
  configureStudentAccount
};

