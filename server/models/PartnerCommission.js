const mongoose = require('mongoose');

/**
 * One row per approved challenge purchase that pays a Master (and maybe one of
 * its Referral Partners). Percentages are snapshotted, so editing a % later
 * only affects future purchases. The unique transactionId is what makes a
 * double approval (webhook + polling, or a backfill re-run) write one row.
 */
const partnerCommissionSchema = new mongoose.Schema({
  transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', required: true, unique: true },
  challengeAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChallengeAccount', default: null },
  buyerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  buyerName: { type: String, default: '' },
  challengeName: { type: String, default: '' },
  accountSize: { type: Number, default: 0 },
  baseAmount: { type: Number, required: true, min: 0 },
  // 'ib' | 'global' | null — kept so a rule on coupon purchases can filter rows.
  couponType: { type: String, default: null },

  masterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  masterPercent: { type: Number, required: true, min: 0, max: 100 },
  masterAmount: { type: Number, required: true, min: 0 },

  partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  partnerPercent: { type: Number, default: null, min: 0, max: 100 },
  partnerAmount: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

// The panels list a Master's / Partner's rows newest first.
partnerCommissionSchema.index({ masterId: 1, createdAt: -1 });
partnerCommissionSchema.index({ partnerId: 1, createdAt: -1 });

module.exports = mongoose.model('PartnerCommission', partnerCommissionSchema);
