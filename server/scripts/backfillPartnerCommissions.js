#!/usr/bin/env node
/**
 * Rebuild missing Master / Referral Partner commission rows from approved
 * challenge purchases. Safe to re-run: the unique transactionId means a row
 * that already exists is skipped, so a second run inserts 0.
 *
 * Usage (from server/):
 *   node scripts/backfillPartnerCommissions.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const ChallengeAccount = require('../models/ChallengeAccount');
const User = require('../models/User');
const { recordForTransaction } = require('../services/partnerCommission.service');

async function main() {
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('Missing MONGODB_URI in env');
    process.exit(1);
  }
  await mongoose.connect(mongoUri);

  // Only buyers who came in through a partner link can produce a row.
  const buyers = await User.find({ referredByPartnerId: { $ne: null } }).select('oderId').lean();
  const cursor = Transaction.find({
    type: 'challenge_purchase',
    status: 'approved',
    oderId: { $in: buyers.map((u) => u.oderId) },
  }).select('-proofImage').cursor();

  let inserted = 0;
  let skipped = 0;
  for await (const tx of cursor) {
    const accountId = tx.challengePurchaseInfo?.challengeAccountId;
    const account = accountId
      ? await ChallengeAccount.findById(accountId).select('userId initialBalance').lean()
      : null;
    try {
      if (await recordForTransaction(tx, account)) inserted += 1;
      else skipped += 1;
    } catch (err) {
      skipped += 1;
      console.error('[backfill] tx', String(tx._id), err.message);
    }
  }
  console.log(`inserted ${inserted}, skipped ${skipped}`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
