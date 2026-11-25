const visitorService = require('../services/visitorService');
const { asyncHandler } = require('../utils/errors');

const listVisitors = asyncHandler(async (req, res) => {
  const visitors = await visitorService.getVisitors({
    status: req.query.status,
    date: req.query.date,
    q: req.query.q
  });
  res.json({ success: true, data: visitors });
});

const getVisitorById = asyncHandler(async (req, res) => {
  const visitor = await visitorService.getVisitorById(parseInt(req.params.id, 10));
  res.json({ success: true, data: visitor });
});

const registerVisitor = asyncHandler(async (req, res) => {
  const visitor = await visitorService.registerVisitor(req.body, req.session.user.id);
  res.status(201).json({
    success: true,
    message: `${visitor.visitorName} checked in successfully.`,
    data: visitor
  });
});

const updateVisitor = asyncHandler(async (req, res) => {
  const visitor = await visitorService.updateVisitor(parseInt(req.params.id, 10), req.body, req.session.user.id);
  res.json({
    success: true,
    message: 'Visitor record updated.',
    data: visitor
  });
});

const checkOutVisitor = asyncHandler(async (req, res) => {
  const visitor = await visitorService.checkOutVisitor(parseInt(req.params.id, 10), req.session.user.id);
  res.json({
    success: true,
    message: `${visitor.visitorName} checked out.`,
    data: visitor
  });
});

const deleteVisitor = asyncHandler(async (req, res) => {
  await visitorService.deleteVisitor(parseInt(req.params.id, 10), req.session.user.id);
  res.json({ success: true, message: 'Visitor record deleted.' });
});

module.exports = {
  listVisitors,
  getVisitorById,
  registerVisitor,
  updateVisitor,
  checkOutVisitor,
  deleteVisitor
};

