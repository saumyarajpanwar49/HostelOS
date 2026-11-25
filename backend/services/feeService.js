const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');
const { logActivity } = require('../utils/activityLogger');

function computeInvoiceStatus(totalAmount, paidAmount, dueDate) {
  if (paidAmount >= totalAmount) return 'Paid';
  const today = new Date().toISOString().split('T')[0];
  const dueStr = dueDate ? new Date(dueDate).toISOString().split('T')[0] : today;
  if (dueStr < today) return 'Overdue';
  if (paidAmount > 0) return 'Partial';
  return 'Pending';
}

function mapPaymentRow(row) {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    amount: Number(row.amount),
    date: row.payment_date ? new Date(row.payment_date).toISOString().split('T')[0] : '',
    method: row.method,
    transactionId: row.transaction_id || '',
    notes: row.notes || '',
    createdAt: row.created_at
  };
}

function mapInvoiceRow(row, payments = []) {
  return {
    id: row.id,
    invoiceNo: row.invoice_no,
    studentId: row.student_id,
    studentRoll: row.student_roll || '',
    studentName: row.student_name || '',
    feeType: row.fee_type,
    totalAmount: Number(row.total_amount),
    paidAmount: Number(row.paid_amount),
    balance: Number(row.balance),
    dueDate: row.due_date ? new Date(row.due_date).toISOString().split('T')[0] : '',
    status: row.status,
    payments,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function getFees(filters = {}) {
  const params = [];
  const conditions = [];

  if (filters.studentId) {
    params.push(parseInt(filters.studentId, 10));
    conditions.push(`i.student_id = $${params.length}`);
  }
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`LOWER(i.status) = LOWER($${params.length})`);
  }
  if (filters.q) {
    params.push(`%${filters.q.trim().toLowerCase()}%`);
    conditions.push(`(
      LOWER(i.invoice_no) LIKE $${params.length}
      OR LOWER(s.name) LIKE $${params.length}
      OR LOWER(s.roll_no) LIKE $${params.length}
      OR LOWER(i.fee_type) LIKE $${params.length}
    )`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const invRes = await query(
    `SELECT i.*, s.roll_no AS student_roll, s.name AS student_name
     FROM invoices i
     JOIN students s ON s.id = i.student_id
     ${whereClause}
     ORDER BY i.id DESC`,
    params
  );

  if (!invRes.rows.length) return [];

  const invoiceIds = invRes.rows.map((r) => r.id);
  const payRes = await query(
    `SELECT * FROM payments WHERE invoice_id = ANY($1::int[]) ORDER BY payment_date ASC, id ASC`,
    [invoiceIds]
  );

  const paymentsByInvoice = new Map();
  for (const p of payRes.rows) {
    if (!paymentsByInvoice.has(p.invoice_id)) paymentsByInvoice.set(p.invoice_id, []);
    paymentsByInvoice.get(p.invoice_id).push(mapPaymentRow(p));
  }

  return invRes.rows.map((row) => mapInvoiceRow(row, paymentsByInvoice.get(row.id) || []));
}

async function getFeeById(invoiceId) {
  const invRes = await query(
    `SELECT i.*, s.roll_no AS student_roll, s.name AS student_name
     FROM invoices i
     JOIN students s ON s.id = i.student_id
     WHERE i.id = $1`,
    [invoiceId]
  );
  if (!invRes.rows.length) {
    throw new AppError('Fee invoice not found.', 404);
  }
  const payRes = await query(
    `SELECT * FROM payments WHERE invoice_id = $1 ORDER BY payment_date ASC, id ASC`,
    [invoiceId]
  );
  return mapInvoiceRow(invRes.rows[0], payRes.rows.map(mapPaymentRow));
}

async function createInvoice(data, actorUserId = null) {
  const studentId = parseInt(data.studentId, 10);
  const totalAmount = Number(data.totalAmount);
  const initialPaid = Number(data.paidAmount || 0);
  const feeType = String(data.feeType || 'Semester Hostel & Mess Fee').trim();
  const dueDate = data.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    throw new AppError('Total fee amount must be a positive number.', 400);
  }
  if (!Number.isFinite(initialPaid) || initialPaid < 0) {
    throw new AppError('Paid amount cannot be negative.', 400);
  }
  if (initialPaid > totalAmount) {
    throw new AppError('Initial paid amount cannot exceed total fee amount.', 400);
  }

  return withTransaction(async (client) => {
    const stuRes = await client.query(`SELECT id, name, roll_no FROM students WHERE id = $1`, [studentId]);
    if (!stuRes.rows.length) {
      throw new AppError('Student does not exist.', 404);
    }
    const student = stuRes.rows[0];

    const year = new Date().getFullYear();
    const seqSuffix = `${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
    const invoiceNo = data.invoiceNo || `INV-${year}-${seqSuffix}`;
    const status = computeInvoiceStatus(totalAmount, initialPaid, dueDate);

    const invRes = await client.query(
      `INSERT INTO invoices (invoice_no, student_id, fee_type, total_amount, paid_amount, due_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [invoiceNo, studentId, feeType, totalAmount, initialPaid, dueDate, status]
    );
    const invoice = invRes.rows[0];

    const payments = [];
    if (initialPaid > 0) {
      const payMethod = data.paymentMethod || 'Cash';
      const txnId = data.transactionId || `INIT-${invoice.id}`;
      const payDate = data.paymentDate || new Date().toISOString().split('T')[0];
      const payRes = await client.query(
        `INSERT INTO payments (invoice_id, amount, payment_date, method, transaction_id, notes, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [invoice.id, initialPaid, payDate, payMethod, txnId, 'Initial payment recorded at billing', actorUserId]
      );
      payments.push(mapPaymentRow(payRes.rows[0]));
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'fee',
      title: 'Fee Invoice Generated',
      description: `Invoice ${invoiceNo} (₹${totalAmount.toLocaleString('en-IN')}) issued to ${student.name}`,
      icon: 'dollar'
    });

    return mapInvoiceRow({ ...invoice, student_roll: student.roll_no, student_name: student.name }, payments);
  });
}

async function updateInvoice(invoiceId, data, actorUserId = null) {
  return withTransaction(async (client) => {
    const invRes = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [invoiceId]);
    if (!invRes.rows.length) {
      throw new AppError('Fee invoice not found.', 404);
    }
    const current = invRes.rows[0];

    const studentId = data.studentId ? parseInt(data.studentId, 10) : current.student_id;
    const stuRes = await client.query(`SELECT id, name, roll_no FROM students WHERE id = $1`, [studentId]);
    if (!stuRes.rows.length) {
      throw new AppError('Student does not exist.', 404);
    }
    const student = stuRes.rows[0];

    const totalAmount = data.totalAmount !== undefined ? Number(data.totalAmount) : Number(current.total_amount);
    const paidAmount = Number(current.paid_amount);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      throw new AppError('Total amount must be greater than zero.', 400);
    }
    if (totalAmount < paidAmount) {
      throw new AppError(`Total amount cannot be less than already collected amount (₹${paidAmount}).`, 400);
    }

    const dueDate = data.dueDate || current.due_date;
    const feeType = data.feeType ? String(data.feeType).trim() : current.fee_type;
    const status = computeInvoiceStatus(totalAmount, paidAmount, dueDate);

    const updatedRes = await client.query(
      `UPDATE invoices
       SET student_id = $1, fee_type = $2, total_amount = $3, due_date = $4, status = $5, updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [studentId, feeType, totalAmount, dueDate, status, invoiceId]
    );

    const payRes = await client.query(
      `SELECT * FROM payments WHERE invoice_id = $1 ORDER BY payment_date ASC, id ASC`,
      [invoiceId]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'fee',
      title: 'Fee Record Updated',
      description: `Invoice ${current.invoice_no} updated`,
      icon: 'dollar'
    });

    return mapInvoiceRow(
      { ...updatedRes.rows[0], student_roll: student.roll_no, student_name: student.name },
      payRes.rows.map(mapPaymentRow)
    );
  });
}

async function recordPayment(invoiceId, paymentData, actorUserId = null) {
  const amount = Number(paymentData.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('Payment amount must be greater than zero.', 400);
  }

  return withTransaction(async (client) => {
    const invRes = await client.query(
      `SELECT i.*, s.roll_no AS student_roll, s.name AS student_name
       FROM invoices i
       JOIN students s ON s.id = i.student_id
       WHERE i.id = $1
       FOR UPDATE OF i`,
      [invoiceId]
    );
    if (!invRes.rows.length) {
      throw new AppError('Fee invoice not found.', 404);
    }
    const invoice = invRes.rows[0];
    const currentBalance = Number(invoice.balance);

    if (currentBalance <= 0) {
      throw new AppError('This invoice is already fully paid.', 400);
    }
    if (amount > currentBalance) {
      throw new AppError(`Payment amount (₹${amount}) cannot exceed outstanding balance (₹${currentBalance}).`, 400);
    }

    const paymentDate = paymentData.date || new Date().toISOString().split('T')[0];
    const method = paymentData.method || 'Cash';
    const transactionId = (paymentData.transactionId || '').trim() || `TXN-${Date.now()}`;
    const notes = (paymentData.notes || '').trim() || 'Payment recorded';

    await client.query(
      `INSERT INTO payments (invoice_id, amount, payment_date, method, transaction_id, notes, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [invoiceId, amount, paymentDate, method, transactionId, notes, actorUserId]
    );

    const newPaidAmount = Number(invoice.paid_amount) + amount;
    const newStatus = computeInvoiceStatus(Number(invoice.total_amount), newPaidAmount, invoice.due_date);

    const updatedRes = await client.query(
      `UPDATE invoices
       SET paid_amount = $1, status = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [newPaidAmount, newStatus, invoiceId]
    );

    const payRes = await client.query(
      `SELECT * FROM payments WHERE invoice_id = $1 ORDER BY payment_date ASC, id ASC`,
      [invoiceId]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'fee',
      title: 'Payment Received',
      description: `₹${amount.toLocaleString('en-IN')} recorded for ${invoice.invoice_no} (${invoice.student_name})`,
      icon: 'dollar'
    });

    return mapInvoiceRow(
      { ...updatedRes.rows[0], student_roll: invoice.student_roll, student_name: invoice.student_name },
      payRes.rows.map(mapPaymentRow)
    );
  });
}

async function deleteInvoice(invoiceId, actorUserId = null) {
  const res = await query(`DELETE FROM invoices WHERE id = $1 RETURNING invoice_no`, [invoiceId]);
  if (!res.rows.length) {
    throw new AppError('Fee record not found.', 404);
  }
  await logActivity(null, {
    userId: actorUserId,
    type: 'fee',
    title: 'Fee Record Deleted',
    description: `Invoice ${res.rows[0].invoice_no} deleted`,
    icon: 'dollar'
  });
  return true;
}

module.exports = {
  getFees,
  getFeeById,
  createInvoice,
  updateInvoice,
  recordPayment,
  deleteInvoice
};

