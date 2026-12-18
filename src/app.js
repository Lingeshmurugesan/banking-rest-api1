import express from 'express';
import crypto from 'node:crypto';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';

const app = express();
app.use(express.json());

const swaggerDocument = YAML.load('./docs/openapi.yaml');
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// ==========================================
// 1. IN-MEMORY DATABASE & ACTIVE TOKENS
// ==========================================
const activeTokens = new Map(); // Stores { token: { role: 'user' | 'admin', expiresAt } }

let customers = [
  {
    id: 1,
    bank_account_no: 'ACC1001',
    name: 'Ahmad Razak',
    email_id: 'ahmad@example.com',
    contact_no: '+60123456789',
    bank_balance: 50000
  }
];
let nextId = 2;

// ==========================================
// 2. AUTHENTICATION & AUTHORIZATION MIDDLEWARE
// ==========================================

// Checks if a valid Bearer token is present (401 if missing/invalid/expired)
function authRequest(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
  }

  const token = authHeader.split(' ')[1];
  const session = activeTokens.get(token);

  if (!session || Date.now() > session.expiresAt) {
    activeTokens.delete(token);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }

  req.user = session; // Attach role ('user' or 'admin') to the request
  next();
}

// Checks if the authenticated user has 'admin' role (403 if regular user)
function authAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Admin access required' });
  }
  next();
}

// ==========================================
// 3. PUBLIC ROUTES (No Token Needed)
// ==========================================

// Health Check
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    service: 'Banking REST API',
    timestamp: new Date().toISOString()
  });
});

// Generate 5-minute Bearer Token (Pass {"role": "admin"} or {"role": "user"})
app.post('/auth/token', (req, res) => {
  const role = req.body?.role === 'admin' ? 'admin' : 'user';
  const token = crypto.randomBytes(16).toString('hex');
  const expiresInMs = 5 * 60 * 1000; // 5 minutes

  activeTokens.set(token, {
    role,
    expiresAt: Date.now() + expiresInMs
  });

  res.status(200).json({
    access_token: token,
    token_type: 'Bearer',
    role,
    expires_in: 300
  });
});

// ==========================================
// 4. PROTECTED BANKING ROUTES
// ==========================================

// 1. GET all customers (Requires valid token: User or Admin)
app.get('/customers', authRequest, (req, res) => {
  res.status(200).json(customers);
});

// 2. GET single customer by ID (Requires valid token: User or Admin)
app.get('/customers/:id', authRequest, (req, res) => {
  const customer = customers.find(c => c.id === Number(req.params.id));
  if (!customer) {
    return res.status(404).json({ error: 'Customer not found' });
  }
  res.status(200).json(customer);
});

// 3. POST create new customer (Admin Only)
app.post('/customers', authRequest, authAdmin, (req, res) => {
  const { bank_account_no, name, email_id, contact_no, bank_balance } = req.body;

  if (!bank_account_no || !name || !email_id) {
    return res.status(400).json({ error: 'bank_account_no, name, and email_id are required' });
  }

  const duplicate = customers.some(
    c => c.bank_account_no === bank_account_no || c.email_id === email_id
  );
  if (duplicate) {
    return res.status(409).json({ error: 'Account number or email already exists' });
  }

  const newCustomer = {
    id: nextId++,
    bank_account_no,
    name,
    email_id,
    contact_no: contact_no || '',
    bank_balance: Number(bank_balance) || 0
  };

  customers.push(newCustomer);
  res.status(201).json(newCustomer);
});

// 4. PUT full update of a customer (Admin Only)
app.put('/customers/:id', authRequest, authAdmin, (req, res) => {
  const index = customers.findIndex(c => c.id === Number(req.params.id));
  if (index === -1) {
    return res.status(404).json({ error: 'Customer not found' });
  }

  const { bank_account_no, name, email_id, contact_no, bank_balance } = req.body;
  if (!bank_account_no || !name || !email_id) {
    return res.status(400).json({ error: 'All core fields are required for PUT' });
  }

  customers[index] = {
    id: Number(req.params.id),
    bank_account_no,
    name,
    email_id,
    contact_no: contact_no || '',
    bank_balance: Number(bank_balance) || 0
  };

  res.status(200).json(customers[index]);
});

// 5. PATCH partial update of a customer (Requires valid token: User or Admin)
app.patch('/customers/:id', authRequest, (req, res) => {
  const customer = customers.find(c => c.id === Number(req.params.id));
  if (!customer) {
    return res.status(404).json({ error: 'Customer not found' });
  }

  Object.assign(customer, req.body, { id: customer.id });
  res.status(200).json(customer);
});

// 6. DELETE customer (Admin Only)
app.delete('/customers/:id', authRequest, authAdmin, (req, res) => {
  const index = customers.findIndex(c => c.id === Number(req.params.id));
  if (index === -1) {
    return res.status(404).json({ error: 'Customer not found' });
  }

  const deleted = customers.splice(index, 1)[0];
  res.status(200).json({ message: 'Customer deleted', customer: deleted });
});

// 7. POST transaction - DEPOSIT, WITHDRAWAL, TRANSFER (Requires valid token: User or Admin)
app.post('/transactions', authRequest, (req, res) => {
  const { id, bank_account_no, type, amount, description } = req.body;
  const customer = customers.find(
    c => c.id === Number(id) && c.bank_account_no === bank_account_no
  );

  if (!customer) {
    return res.status(404).json({ error: 'Account not found' });
  }

  const txAmount = Number(amount);
  if (type === 'DEPOSIT') {
    customer.bank_balance += txAmount;
  } else if (type === 'WITHDRAWAL' || type === 'TRANSFER') {
    if (customer.bank_balance < txAmount) {
      return res.status(400).json({ error: 'Insufficient balance' });
    }
    customer.bank_balance -= txAmount;
  } else {
    return res.status(400).json({ error: 'Invalid transaction type' });
  }

  res.status(201).json({
    transaction: {
      id: customer.id,
      bank_account_no,
      type,
      amount: txAmount,
      description: description || ''
    },
    updated_balance: customer.bank_balance
  });
});

export default app;
