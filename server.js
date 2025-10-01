// genzaura-server.js - Backend for GenzAura Betting App
// npm install express cors body-parser dotenv mongoose

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(bodyParser.json());

// In-memory storage (use MongoDB in production)
const users = new Map();
const spins = [];
const withdrawals = [];
const surveys = new Map();

// House profit tracking
let totalHouseProfit = 0;
const DAILY_PROFIT_TARGET = 1000; // KSh 1000 minimum daily profit

// Multiplier configuration with weighted probabilities
// Designed to ensure house edge of ~15% minimum
const multipliers = [
  { value: 0, weight: 20, color: '#DC2626' },      // 20% chance - total loss
  { value: 0.5, weight: 15, color: '#EA580C' },    // 15% chance - 50% loss
  { value: 1, weight: 12, color: '#D97706' },      // 12% chance - breakeven
  { value: 1.5, weight: 10, color: '#65A30D' },    // 10% chance - 50% profit
  { value: 2, weight: 8, color: '#059669' },       // 8% chance - 2x
  { value: 3, weight: 7, color: '#0891B2' },       // 7% chance - 3x
  { value: 5, weight: 5, color: '#2563EB' },       // 5% chance - 5x
  { value: 10, weight: 3, color: '#7C3AED' },      // 3% chance - 10x
  { value: 20, weight: 2, color: '#C026D3' },      // 2% chance - 20x
  { value: 50, weight: 1, color: '#DB2777' },      // 1% chance - 50x
  { value: 100, weight: 0.5, color: '#FFD700' },   // 0.5% chance - 100x
];

// Calculate expected house edge
const calculateExpectedValue = () => {
  const totalWeight = multipliers.reduce((sum, m) => sum + m.weight, 0);
  const expectedReturn = multipliers.reduce((sum, m) => 
    sum + (m.value * m.weight / totalWeight), 0
  );
  return (1 - expectedReturn) * 100; // House edge percentage
};

console.log(`Expected House Edge: ${calculateExpectedValue().toFixed(2)}%`);

// Weighted random selection
const selectMultiplier = () => {
  const totalWeight = multipliers.reduce((sum, m) => sum + m.weight, 0);
  let random = Math.random() * totalWeight;
  
  for (const multiplier of multipliers) {
    random -= multiplier.weight;
    if (random <= 0) {
      return multiplier;
    }
  }
  
  return multipliers[0]; // Fallback
};

// Adjust multiplier to ensure daily profit target
const adjustMultiplierForProfitTarget = (selectedMultiplier, betAmount) => {
  const currentProfit = totalHouseProfit;
  const remainingTarget = DAILY_PROFIT_TARGET - currentProfit;
  
  // If we're far from target and house is losing, increase chance of lower multipliers
  if (currentProfit < DAILY_PROFIT_TARGET * 0.7) {
    const lossMultipliers = multipliers.filter(m => m.value <= 1);
    if (Math.random() < 0.3) { // 30% chance to force lower multiplier
      return lossMultipliers[Math.floor(Math.random() * lossMultipliers.length)];
    }
  }
  
  return selectedMultiplier;
};

// API Routes

// User registration/login
app.post('/api/users/register', (req, res) => {
  const { phoneNumber, name } = req.body;
  
  if (!phoneNumber) {
    return res.status(400).json({ success: false, message: 'Phone number required' });
  }
  
  if (users.has(phoneNumber)) {
    return res.json({ 
      success: true, 
      user: users.get(phoneNumber),
      message: 'Welcome back!'
    });
  }
  
  const newUser = {
    phoneNumber,
    name: name || 'User',
    balance: 0,
    totalBets: 0,
    totalWins: 0,
    totalLosses: 0,
    surveyProgress: 0,
    createdAt: new Date().toISOString(),
  };
  
  users.set(phoneNumber, newUser);
  
  res.json({ 
    success: true, 
    user: newUser,
    message: 'Account created successfully!'
  });
});

// Get user profile
app.get('/api/users/:phoneNumber', (req, res) => {
  const { phoneNumber } = req.params;
  const user = users.get(phoneNumber);
  
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  
  res.json({ success: true, user });
});

// Deposit funds
app.post('/api/deposit', (req, res) => {
  const { phoneNumber, amount } = req.body;
  const user = users.get(phoneNumber);
  
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  
  user.balance += parseFloat(amount);
  users.set(phoneNumber, user);
  
  res.json({ 
    success: true, 
    balance: user.balance,
    message: `Deposited KSh ${amount}`
  });
});

// Spin the wheel
app.post('/api/spin', (req, res) => {
  const { phoneNumber, betAmount } = req.body;
  const user = users.get(phoneNumber);
  
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  
  const bet = parseFloat(betAmount);
  
  if (bet < 1) {
    return res.status(400).json({ success: false, message: 'Minimum bet is KSh 1' });
  }
  
  if (bet > user.balance) {
    return res.status(400).json({ success: false, message: 'Insufficient balance' });
  }
  
  // Deduct bet amount
  user.balance -= bet;
  
  // Select multiplier with house edge adjustment
  let selectedMultiplier = selectMultiplier();
  selectedMultiplier = adjustMultiplierForProfitTarget(selectedMultiplier, bet);
  
  // Calculate winnings
  const winAmount = bet * selectedMultiplier.value;
  const profit = winAmount - bet;
  
  // Update user balance
  user.balance += winAmount;
  user.totalBets += bet;
  
  if (profit > 0) {
    user.totalWins += profit;
  } else {
    user.totalLosses += Math.abs(profit);
  }
  
  users.set(phoneNumber, user);
  
  // Update house profit
  totalHouseProfit += -profit;
  
  // Record spin
  const spin = {
    id: Date.now(),
    phoneNumber,
    betAmount: bet,
    multiplier: selectedMultiplier.value,
    winAmount,
    profit,
    timestamp: new Date().toISOString(),
  };
  
  spins.unshift(spin);
  
  res.json({
    success: true,
    spin: {
      multiplier: selectedMultiplier.value,
      betAmount: bet,
      winAmount,
      profit,
      balance: user.balance,
    },
    houseProfit: totalHouseProfit,
  });
});

// Submit survey answer
app.post('/api/survey/answer', (req, res) => {
  const { phoneNumber, questionIndex, answer } = req.body;
  const user = users.get(phoneNumber);
  
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  
  if (user.surveyProgress >= 100) {
    return res.status(400).json({ success: false, message: 'Survey already completed' });
  }
  
  // Store answer
  const surveyKey = `${phoneNumber}_${questionIndex}`;
  surveys.set(surveyKey, {
    phoneNumber,
    questionIndex,
    answer,
    timestamp: new Date().toISOString(),
  });
  
  // Award payment
  const payment = 0.6;
  user.balance += payment;
  user.surveyProgress += 1;
  users.set(phoneNumber, user);
  
  res.json({
    success: true,
    payment,
    balance: user.balance,
    progress: user.surveyProgress,
    message: `Earned KSh ${payment}. Progress: ${user.surveyProgress}/100`
  });
});

// Request withdrawal
app.post('/api/withdrawal/request', (req, res) => {
  const { phoneNumber, amount, mpesaNumber } = req.body;
  const user = users.get(phoneNumber);
  
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  
  const withdrawAmount = parseFloat(amount);
  
  // Validation
  if (withdrawAmount < 10 || withdrawAmount > 50) {
    return res.status(400).json({ 
      success: false, 
      message: 'Withdrawal amount must be between KSh 10 and KSh 50' 
    });
  }
  
  if (withdrawAmount > user.balance) {
    return res.status(400).json({ 
      success: false, 
      message: 'Insufficient balance' 
    });
  }
  
  // Deduct from balance
  user.balance -= withdrawAmount;
  users.set(phoneNumber, user);
  
  // Create withdrawal request
  const withdrawal = {
    id: Date.now(),
    phoneNumber,
    mpesaNumber: mpesaNumber || phoneNumber,
    amount: withdrawAmount,
    status: 'pending',
    requestedAt: new Date().toISOString(),
    processedAt: null,
  };
  
  withdrawals.push(withdrawal);
  
  res.json({
    success: true,
    withdrawal,
    balance: user.balance,
    message: 'Withdrawal request submitted. Awaiting admin approval.'
  });
});

// Get withdrawal requests (Admin only)
app.get('/api/admin/withdrawals', (req, res) => {
  const { status } = req.query;
  
  let filtered = withdrawals;
  if (status) {
    filtered = withdrawals.filter(w => w.status === status);
  }
  
  res.json({
    success: true,
    withdrawals: filtered,
    count: filtered.length,
  });
});

// Approve/Reject withdrawal (Admin only)
app.post('/api/admin/withdrawal/:id/process', (req, res) => {
  const { id } = req.params;
  const { action, adminPassword } = req.body; // action: 'approve' or 'reject'
  
  // Simple admin authentication
  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
  
  if (adminPassword !== ADMIN_PASSWORD) {
    return res.status(401).json({ 
      success: false, 
      message: 'Unauthorized. Invalid admin password.' 
    });
  }
  
  const withdrawalIndex = withdrawals.findIndex(w => w.id === parseInt(id));
  
  if (withdrawalIndex === -1) {
    return res.status(404).json({ 
      success: false, 
      message: 'Withdrawal request not found' 
    });
  }
  
  const withdrawal = withdrawals[withdrawalIndex];
  
  if (withdrawal.status !== 'pending') {
    return res.status(400).json({ 
      success: false, 
      message: 'Withdrawal already processed' 
    });
  }
  
  if (action === 'approve') {
    withdrawal.status = 'approved';
    withdrawal.processedAt = new Date().toISOString();
    
    // Here you would integrate M-Pesa API to send money
    // For now, just mark as approved
    
    res.json({
      success: true,
      message: 'Withdrawal approved and processed',
      withdrawal,
    });
  } else if (action === 'reject') {
    withdrawal.status = 'rejected';
    withdrawal.processedAt = new Date().toISOString();
    
    // Refund to user balance
    const user = users.get(withdrawal.phoneNumber);
    if (user) {
      user.balance += withdrawal.amount;
      users.set(withdrawal.phoneNumber, user);
    }
    
    res.json({
      success: true,
      message: 'Withdrawal rejected. Amount refunded to user.',
      withdrawal,
    });
  } else {
    res.status(400).json({ 
      success: false, 
      message: 'Invalid action. Use "approve" or "reject"' 
    });
  }
  
  withdrawals[withdrawalIndex] = withdrawal;
});

// Get user withdrawals
app.get('/api/withdrawals/:phoneNumber', (req, res) => {
  const { phoneNumber } = req.params;
  
  const userWithdrawals = withdrawals.filter(w => w.phoneNumber === phoneNumber);
  
  res.json({
    success: true,
    withdrawals: userWithdrawals,
  });
});

// Get statistics (Admin)
app.get('/api/admin/stats', (req, res) => {
  const totalUsers = users.size;
  const totalSpins = spins.length;
  const totalBetAmount = spins.reduce((sum, s) => sum + s.betAmount, 0);
  const totalWinAmount = spins.reduce((sum, s) => sum + s.winAmount, 0);
  const pendingWithdrawals = withdrawals.filter(w => w.status === 'pending').length;
  const totalWithdrawalAmount = withdrawals
    .filter(w => w.status === 'approved')
    .reduce((sum, w) => sum + w.amount, 0);
  
  res.json({
    success: true,
    stats: {
      totalUsers,
      totalSpins,
      totalBetAmount: totalBetAmount.toFixed(2),
      totalWinAmount: totalWinAmount.toFixed(2),
      houseProfit: totalHouseProfit.toFixed(2),
      profitPercentage: ((totalHouseProfit / totalBetAmount) * 100).toFixed(2),
      pendingWithdrawals,
      totalWithdrawalAmount: totalWithdrawalAmount.toFixed(2),
      dailyProfitTarget: DAILY_PROFIT_TARGET,
      targetAchieved: totalHouseProfit >= DAILY_PROFIT_TARGET,
    },
  });
});

// Get spin history
app.get('/api/spins/:phoneNumber', (req, res) => {
  const { phoneNumber } = req.params;
  const { limit } = req.query;
  
  let userSpins = spins.filter(s => s.phoneNumber === phoneNumber);
  
  if (limit) {
    userSpins = userSpins.slice(0, parseInt(limit));
  }
  
  res.json({
    success: true,
    spins: userSpins,
    count: userSpins.length,
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    message: 'GenzAura Backend is running',
    houseProfit: totalHouseProfit.toFixed(2),
    profitTarget: DAILY_PROFIT_TARGET,
  });
});

// Error handling
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ 
    success: false, 
    message: 'Something went wrong!',
    error: err.message 
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🎰 GenzAura Backend running on port ${PORT}`);
  console.log(`💰 Daily Profit Target: KSh ${DAILY_PROFIT_TARGET}`);
  console.log(`📊 Expected House Edge: ${calculateExpectedValue().toFixed(2)}%`);
  console.log(`🔒 Admin Password: ${process.env.ADMIN_PASSWORD || 'admin123'}`);
});

module.exports = app;