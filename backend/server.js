const http = require('http');
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const ROOT = __dirname;
const FRONTEND_DIR = path.resolve(ROOT, '..', 'frontend');
loadLocalEnv();

const PORT = parseInt(process.env.PORT, 10) || 8000;
const DB_TYPE = process.env.DB_TYPE || (process.env.MONGODB_URI ? 'mongodb' : 'local');
const useLocalStorage = DB_TYPE === 'local';

let client = null;
let db = null;

if (!useLocalStorage) {
  const MONGO_URI = process.env.MONGODB_URI || process.env.MONGODB_URL;
  if (!MONGO_URI) {
    console.warn('Warning: DB_TYPE is mongodb but MONGODB_URI is not set. Falling back to local storage.');
  } else {
    try {
      client = new MongoClient(MONGO_URI);
    } catch (e) {
      console.warn('Warning: Could not initialize MongoClient. Falling back to local storage:', e.message);
    }
  }
}

const dbFolder = path.join(ROOT, 'db');
if (!fs.existsSync(dbFolder)) {
  fs.mkdirSync(dbFolder, { recursive: true });
}

function readJsonFile(filename, defaultVal = []) {
  const filePath = path.join(dbFolder, filename);
  if (!fs.existsSync(filePath)) {
    try {
      fs.writeFileSync(filePath, JSON.stringify(defaultVal, null, 2), 'utf8');
    } catch (err) {
      console.error(`Error creating default file ${filename}:`, err);
    }
    return defaultVal;
  }
  try {
    let raw = fs.readFileSync(filePath, 'utf8');
    if (raw.charCodeAt(0) === 0xFEFF) {
      raw = raw.slice(1);
    }
    raw = raw.trim();
    return raw ? JSON.parse(raw) : defaultVal;
  } catch (err) {
    console.error(`Error reading ${filename}:`, err);
    return defaultVal;
  }
}

function writeJsonFile(filename, data) {
  const filePath = path.join(dbFolder, filename);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error(`Error writing ${filename}:`, err);
  }
}

function getDefaultSettings() {
  return {
    companyName: 'Al Haseena Exports',
    harborLocation: 'Kasimedu Fishing Harbor, Chennai',
    proprietorName: 'M S Bhathrudeen',
    contactPhone: '+91 9841021203',
    contactEmail: 'alhaseenaexports@gmail.com',
    mandiLicenseNo: 'TN-CHE-KSM-2024-88',
    gstin: '33AABCA1234F1Z5',
    tagline: 'Wholesale Fish Commission Agent & Consignment Exporter',
    defaultCommission: 5,
    commissionMode: 'percent',
    trackBrokingProfit: true,
    autoCarryForward: true,
    deductLorryBhada: true,
    deductIce: true,
    deductCoolie: true,
    deductStorage: false,
    defaultCreditDays: 7,
    defaultCreditLimit: 50000,
    enableOverdueBlinking: true,
    strictCreditLock: false,
    enableBadDebtProtection: true,
    invoicePrefix: 'ALH-',
    hideDealerOnBuyerInvoice: true,
    printFormat: 'a4',
    whatsappTemplate: 'AL HASEENA EXPORTS: {crates} Box {fish} = Rs.{amount}. Balance to Pay: Rs.{balance}. Thank you!',
    enableHourlyQuotes: true,
    quoteRotationFrequency: 'hourly',
    quoteManualCycle: true,
    soundAlerts: true,
    settingsPin: '8181',
    openingCashInHand: 0
  };
}

function matchItem(item, query) {
  if (!query || Object.keys(query).length === 0) return true;
  for (const key in query) {
    const val = query[key];
    if (key === '$or' && Array.isArray(val)) {
      if (!val.some(subQ => matchItem(item, subQ))) return false;
      continue;
    }
    if (val instanceof RegExp) {
      if (!val.test(String(item[key] || ''))) return false;
      continue;
    }
    if (val && typeof val === 'object' && !(val instanceof RegExp)) {
      if ('$gt' in val) {
        if (!(item[key] > val.$gt)) return false;
      } else if ('$gte' in val) {
        if (!(item[key] >= val.$gte)) return false;
      } else if ('$lt' in val) {
        if (!(item[key] < val.$lt)) return false;
      } else if ('$lte' in val) {
        if (!(item[key] <= val.$lte)) return false;
      } else if ('$ne' in val) {
        if (item[key] === val.$ne) return false;
      } else if ('$in' in val) {
        if (!Array.isArray(val.$in) || !val.$in.includes(item[key])) return false;
      } else if ('$nin' in val) {
        if (Array.isArray(val.$nin) && val.$nin.includes(item[key])) return false;
      } else {
        if (JSON.stringify(item[key]) !== JSON.stringify(val)) return false;
      }
    } else {
      if (item[key] !== val) return false;
    }
  }
  return true;
}

const localDbWrapper = {
  collection(collectionName) {
    let filename = `${collectionName.toLowerCase()}.json`;

    return {
      find(query = {}) {
        const data = readJsonFile(filename);
        let filtered = data.filter(item => matchItem(item, query));

        const cursor = {
          sort(sortQuery) {
            const sortKey = Object.keys(sortQuery)[0];
            if (sortKey) {
              const sortDir = sortQuery[sortKey];
              filtered.sort((a, b) => {
                const valA = a[sortKey];
                const valB = b[sortKey];
                if (typeof valA === 'string' && typeof valB === 'string') {
                  return valA.localeCompare(valB, undefined, { sensitivity: 'base' }) * sortDir;
                }
                if (valA < valB) return -1 * sortDir;
                if (valA > valB) return 1 * sortDir;
                return 0;
              });
            }
            return this;
          },
          limit(limitVal) {
            filtered = filtered.slice(0, limitVal);
            return this;
          },
          async toArray() {
            return filtered;
          }
        };
        return cursor;
      },

      async findOne(query) {
        const cursor = this.find(query);
        const results = await cursor.toArray();
        return results[0] || null;
      },

      async insertOne(doc) {
        const data = readJsonFile(filename);
        data.push(doc);
        writeJsonFile(filename, data);
        return { insertedId: doc._id || doc.id || Date.now() };
      },

      async insertMany(docs) {
        const data = readJsonFile(filename);
        data.push(...docs);
        writeJsonFile(filename, data);
        return { insertedCount: docs.length };
      },

      async replaceOne(query, doc, options = {}) {
        const data = readJsonFile(filename);
        const index = data.findIndex(item => matchItem(item, query));
        if (index !== -1) {
          data[index] = doc;
        } else if (options.upsert) {
          data.push(doc);
        }
        writeJsonFile(filename, data);
        return { matchedCount: index !== -1 ? 1 : 0, modifiedCount: index !== -1 ? 1 : 0 };
      },

      async updateOne(query, updateDoc) {
        const data = readJsonFile(filename);
        const index = data.findIndex(item => matchItem(item, query));
        if (index !== -1 && updateDoc.$set) {
          data[index] = { ...data[index], ...updateDoc.$set };
          writeJsonFile(filename, data);
        }
        return { matchedCount: index !== -1 ? 1 : 0, modifiedCount: index !== -1 ? 1 : 0 };
      },

      async updateMany(query, updateDoc) {
        const data = readJsonFile(filename);
        let modifiedCount = 0;
        for (let i = 0; i < data.length; i++) {
          if (matchItem(data[i], query)) {
            if (updateDoc.$set) {
              data[i] = { ...data[i], ...updateDoc.$set };
              modifiedCount++;
            }
          }
        }
        if (modifiedCount > 0) {
          writeJsonFile(filename, data);
        }
        return { matchedCount: modifiedCount, modifiedCount };
      },

      async deleteOne(query) {
        const data = readJsonFile(filename);
        const index = data.findIndex(item => matchItem(item, query));
        if (index !== -1) {
          data.splice(index, 1);
          writeJsonFile(filename, data);
        }
        return { deletedCount: index !== -1 ? 1 : 0 };
      },

      async deleteMany(query) {
        let data = readJsonFile(filename);
        const initialLength = data.length;
        data = data.filter(item => !matchItem(item, query));
        writeJsonFile(filename, data);
        return { deletedCount: initialLength - data.length };
      }
    };
  }
};

function loadLocalEnv() {
  const envPath = fs.existsSync(path.join(ROOT, '.env'))
    ? path.join(ROOT, '.env')
    : path.resolve(ROOT, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.substring(0, eqIdx).trim();
    let val = trimmed.substring(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"')) val = val.substring(1, val.length - 1);
    else if (val.startsWith("'") && val.endsWith("'")) val = val.substring(1, val.length - 1);
    process.env[key] = val;
  }
}

function hybridDbWrapper(mongoDb) {
  return {
    collection(collectionName) {
      const mongoCol = mongoDb.collection(collectionName);
      const localCol = localDbWrapper.collection(collectionName);

      return {
        find(query) {
          return mongoCol.find(query);
        },
        async findOne(query) {
          return await mongoCol.findOne(query);
        },
        async insertOne(doc) {
          const res = await mongoCol.insertOne(doc);
          try {
            await localCol.insertOne(doc);
          } catch (e) {
            console.error('Failed to sync insertOne to local storage:', e);
          }
          return res;
        },
        async insertMany(docs) {
          const res = await mongoCol.insertMany(docs);
          try {
            await localCol.insertMany(docs);
          } catch (e) {
            console.error('Failed to sync insertMany to local storage:', e);
          }
          return res;
        },
        async replaceOne(query, doc, options) {
          const res = await mongoCol.replaceOne(query, doc, options);
          try {
            await localCol.replaceOne(query, doc, options);
          } catch (e) {
            console.error('Failed to sync replaceOne to local storage:', e);
          }
          return res;
        },
        async updateOne(query, updateDoc) {
          const res = await mongoCol.updateOne(query, updateDoc);
          try {
            await localCol.updateOne(query, updateDoc);
          } catch (e) {
            console.error('Failed to sync updateOne to local storage:', e);
          }
          return res;
        },
        async updateMany(query, updateDoc) {
          const res = await mongoCol.updateMany(query, updateDoc);
          try {
            await localCol.updateMany(query, updateDoc);
          } catch (e) {
            console.error('Failed to sync updateMany to local storage:', e);
          }
          return res;
        },
        async deleteOne(query) {
          const res = await mongoCol.deleteOne(query);
          try {
            await localCol.deleteOne(query);
          } catch (e) {
            console.error('Failed to sync deleteOne to local storage:', e);
          }
          return res;
        },
        async deleteMany(query) {
          const res = await mongoCol.deleteMany(query);
          try {
            await localCol.deleteMany(query);
          } catch (e) {
            console.error('Failed to sync deleteMany to local storage:', e);
          }
          return res;
        }
      };
    }
  };
}

async function connectDb() {
  if (useLocalStorage || !client) {
    return localDbWrapper;
  }
  if (!db) {
    try {
      await client.connect();
      const mongoDb = client.db('Billify');
      db = hybridDbWrapper(mongoDb);
      console.log('Connected to MongoDB Atlas');
    } catch (err) {
      console.error('Failed to connect to MongoDB Atlas, falling back to local files:', err.message);
      return localDbWrapper;
    }
  }
  return db;
}

// ─────────────────────────────────────────────────────────────────────────────
// DATA MODELS & NORMALIZATION
// ─────────────────────────────────────────────────────────────────────────────

function normalizeContact(data) {
  const now = Date.now();
  const rawOpening = !isNaN(Number(data.openingBalance)) ? Number(data.openingBalance) : 0;
  const rawType = data.openingBalanceType === 'payable' ? 'payable' : 'receivable';
  const opRec = data.openingReceivable !== undefined && !isNaN(Number(data.openingReceivable))
    ? Number(data.openingReceivable)
    : (rawType === 'receivable' ? rawOpening : 0);
  const opPay = data.openingPayable !== undefined && !isNaN(Number(data.openingPayable))
    ? Number(data.openingPayable)
    : (rawType === 'payable' ? rawOpening : 0);

  return {
    id: Number(data.id) || now,
    name: String(data.name || '').trim(),
    phone: String(data.phone || '').trim(),
    address: String(data.address || '').trim(),
    notes: String(data.notes || '').trim(),
    isDealer: true,
    isBuyer: true,
    openingBalance: Math.max(opRec, opPay),
    openingBalanceType: opPay > 0 ? 'payable' : (opRec > 0 ? 'receivable' : rawType),
    openingReceivable: opRec,
    openingPayable: opPay,
    defaultCommissionType: data.defaultCommissionType || 'percent', // 'percent' or 'flat_per_crate'
    defaultCommissionVal: (data.defaultCommissionVal !== undefined && data.defaultCommissionVal !== null && data.defaultCommissionVal !== '') ? Number(data.defaultCommissionVal) : 0,
    creditLimit: !isNaN(Number(data.creditLimit)) ? Number(data.creditLimit) : 0,
    creditPeriod: !isNaN(Number(data.creditPeriod)) ? Number(data.creditPeriod) : 0, // days allowed (-1 for unlimited/bypass)
    bypassCreditCheck: (Number(data.creditLimit) === -1 && Number(data.creditPeriod) === -1) || !!data.bypassCreditCheck,
    isBadDebtDefaulter: !!data.isBadDebtDefaulter,
    badDebtReason: String(data.badDebtReason || ''),
    created: Number(data.created) || now,
    updated: now
  };
}

function normalizeConsignment(data) {
  const now = Date.now();
  return {
    id: Number(data.id) || now,
    consignmentNo: String(data.consignmentNo || `INW-${now}`).trim(),
    date: data.date || new Date().toISOString().split('T')[0],
    dealerId: Number(data.dealerId) || 0,
    dealerName: String(data.dealerName || '').trim(),
    vehicleNo: String(data.vehicleNo || '').trim(),
    driverPhone: String(data.driverPhone || '').trim(),
    // Lorry Bhada (Advance freight paid to driver upon arrival)
    lorryBhada: Number(data.lorryBhada) || 0,
    lorryBhadaMode: data.lorryBhadaMode || 'Cash', // 'Cash', 'Bank', 'UPI'
    lorryBhadaNotes: String(data.lorryBhadaNotes || ''),
    isKg: !!data.isKg,
    items: Array.isArray(data.items)
      ? data.items.map((it, idx) => {
          const crates = Number(it.crates) || 0;
          let kgPerCrate = Number(it.kgPerCrate) || 0;
          let weightKg = Number(it.weightKg) || 0;
          if (data.isKg) {
            if (kgPerCrate > 0 && crates > 0 && weightKg <= kgPerCrate) {
              weightKg = crates * kgPerCrate;
            } else if (!kgPerCrate && weightKg > 0 && crates > 0 && weightKg < 100 && crates >= 10) {
              kgPerCrate = weightKg;
              weightKg = crates * kgPerCrate;
            } else if (!kgPerCrate && weightKg > 0 && crates > 0) {
              kgPerCrate = Math.round((weightKg / crates) * 100) / 100;
            }
          }
          const unsoldCrates = Number(it.unsoldCrates !== undefined ? it.unsoldCrates : crates) || 0;
          let unsoldWeightKg = Number(it.unsoldWeightKg !== undefined ? it.unsoldWeightKg : weightKg) || 0;
          if (data.isKg && kgPerCrate > 0 && unsoldWeightKg <= kgPerCrate && unsoldCrates > 0) {
            unsoldWeightKg = unsoldCrates * kgPerCrate;
          }
          return {
            id: Number(it.id) || idx + 1,
            variety: String(it.variety || '').trim(),
            unit: data.isKg ? 'KG' : (it.unit || 'Crate'),
            crates,
            kgPerCrate,
            weightKg,
            unsoldCrates,
            unsoldWeightKg,
            rateExpectation: Number(it.rateExpectation) || 0,
            notes: String(it.notes || '')
          };
        })
      : [],
    status: data.status || 'Active', // 'Active', 'Settled'
    isSettled: !!data.isSettled,
    movedToGodown: !!data.movedToGodown,
    movedToGodownAt: data.movedToGodownAt ? Number(data.movedToGodownAt) : null,
    settlementId: data.settlementId ? Number(data.settlementId) : null,
    settlementNo: String(data.settlementNo || '').trim(),
    settledDate: String(data.settledDate || '').trim(),
    notes: String(data.notes || ''),
    created: Number(data.created) || now,
    updated: now
  };
}

function normalizeSale(data) {
  const now = Date.now();
  const subtotal = Number(data.subtotal) || 0;
  const discount = Number(data.discount) || 0;
  const total = Number(data.total) !== undefined ? Number(data.total) : Math.max(0, subtotal - discount);
  const prevBal = Number(data.previousBalance) || 0;
  const totalDue = Number(data.totalBalanceDue) !== undefined ? Number(data.totalBalanceDue) : (total + prevBal);
  const paid = Number(data.amountPaid) || 0;
  const closingBal = Number(data.closingBalance) !== undefined ? Number(data.closingBalance) : (totalDue - paid);

  let totalBoxes = Number(data.totalBoxes) || 0;
  const lines = Array.isArray(data.lines)
    ? data.lines.map((l, idx) => {
        const crates = Number(l.crates) || 0;
        const kgPerCrate = Number(l.kgPerCrate) || 0;
        let qty = Number(l.qty) || 0;
        if (crates > 0 && kgPerCrate > 0 && (!qty || qty === crates)) {
          qty = crates * kgPerCrate;
        }
        const rate = Number(l.rate) || 0;
        const hasExplicitAmount = l.amount !== undefined && l.amount !== null && l.amount !== '' && !isNaN(Number(l.amount));
        const amount = hasExplicitAmount
          ? Number(l.amount)
          : ((kgPerCrate > 0 || l.unit === 'Kg' || l.unit === 'KG') && qty > 0 ? qty * rate : (crates > 0 ? crates * rate : (qty > 0 ? qty * rate : 0)));
        return {
          id: Number(l.id) || idx + 1,
          consignmentId: Number(l.consignmentId) || null,
          consignmentNo: String(l.consignmentNo || ''),
          dealerId: Number(l.dealerId) || null,
          dealerName: String(l.dealerName || ''),
          variety: String(l.variety || '').trim(),
          unit: (l.unit === 'Kg' || l.unit === 'KG') ? 'Kg' : ((l.unit === 'Crate' || l.unit === 'Box') ? l.unit : (kgPerCrate > 0 ? 'Kg' : 'Box')),
          crates,
          kgPerCrate,
          qty: qty || crates,
          rate,
          amount
        };
      })
    : [];

  if (!totalBoxes && lines.length > 0) {
    totalBoxes = lines.reduce((sum, l) => sum + (Number(l.crates) || ((l.unit === 'Crate' || l.unit === 'Box') ? Number(l.qty) : 0)), 0);
  }

  return {
    id: Number(data.id) || now,
    billNo: String(data.billNo || `SAL-${now}`).trim(),
    date: data.date || new Date().toISOString().split('T')[0],
    time: data.time || new Date().toLocaleTimeString('en-US', { hour12: false }),
    buyerId: Number(data.buyerId) || 0,
    buyerName: String(data.buyerName || '').trim(),
    buyerPhone: String(data.buyerPhone || '').trim(),
    paymentType: data.paymentType === 'Credit' ? 'Credit' : 'Cash',
    paymentMode: data.paymentMode || 'Cash', // 'Cash', 'UPI', 'Bank'
    totalBoxes,
    lines,
    subtotal,
    discount,
    total,
    previousBalance: prevBal,
    totalBalanceDue: totalDue,
    amountPaid: paid,
    closingBalance: closingBal,
    notes: String(data.notes || ''),
    useAverageRate: !!data.useAverageRate,
    averageRate: Number(data.averageRate) || (totalBoxes > 0 ? Number((subtotal / totalBoxes).toFixed(2)) : 0),
    isBadDebt: !!data.isBadDebt,
    created: Number(data.created) || now,
    updated: now
  };
}

function normalizeSettlement(data) {
  const now = Date.now();
  const gross = Math.round(Number(data.totalReportedGross) || 0);
  const totalExp = Math.round(Number(data.totalExpenses) || 0);
  const commAmt = Math.round(Number(data.commissionAmount) || 0);
  const adj = Number(data.adjustments) || 0;
  const netProceed = Math.ceil(Math.max(0, gross - totalExp - commAmt + adj));
  const prevBal = Number(data.previousBalance) || 0;
  const totalBal = data.totalBalanceDue !== undefined ? Math.ceil(Number(data.totalBalanceDue)) : (netProceed + prevBal);
  const cashPaid = Number(data.cashPaidToday) || 0;
  const closingBal = data.closingBalance !== undefined ? Math.ceil(Number(data.closingBalance)) : (totalBal - cashPaid);

  const items = Array.isArray(data.items)
    ? data.items.map((it, idx) => {
        const crates = Number(it.crates) || (String(it.unit || '').toUpperCase() !== 'KG' ? Number(it.qtySold) || 0 : 0);
        const kgSold = Number(it.kgSold) || (String(it.unit || '').toUpperCase() === 'KG' ? Number(it.qtySold) || 0 : 0);
        const qtySold = Number(it.qtySold) || (kgSold > 0 ? kgSold : crates);
        const reportedRate = Number(it.reportedRate !== undefined ? it.reportedRate : it.systemAvgRate) || 0;
        const hasReportedGross = it.reportedGross !== undefined && it.reportedGross !== null && it.reportedGross !== '' && !isNaN(Number(it.reportedGross));
        const reportedGross = hasReportedGross ? Math.round(Number(it.reportedGross)) : Math.round(qtySold * reportedRate);
        return {
          id: Number(it.id) || idx + 1,
          consignmentId: Number(it.consignmentId) || null,
          consignmentNo: String(it.consignmentNo || ''),
          variety: String(it.variety || ''),
          unit: it.unit || (kgSold > 0 ? 'KG' : 'Crate'),
          isKg: !!(it.isKg || kgSold > 0 || String(it.unit || '').toUpperCase() === 'KG'),
          crates,
          kgPerCrate: Number(it.kgPerCrate) || 0,
          kgSold,
          qtySold,
          realizedRevenue: Math.round(Number(it.realizedRevenue) || 0),
          systemAvgRate: Number(it.systemAvgRate) || 0,
          reportedRate,
          reportedGross,
          brokingProfit: Number(it.brokingProfit) !== undefined ? Number(it.brokingProfit) : ((Number(it.realizedRevenue) || 0) - reportedGross)
        };
      })
    : [];

  const totalQtySold = Number(data.totalQtySold) || items.reduce((s, it) => s + (it.qtySold || 0), 0);
  const avgRate = Number(data.averageRate) || (totalQtySold > 0 ? Math.round(gross / totalQtySold) : 0);
  const isKg = !!(data.isKg || items.some(it => String(it.unit || '').toUpperCase() === 'KG'));

  return {
    id: Number(data.id) || now,
    settlementNo: String(data.settlementNo || `SET-${now}`).trim(),
    date: data.date || new Date().toISOString().split('T')[0],
    isKg,
    dealerId: Number(data.dealerId) || 0,
    dealerName: String(data.dealerName || '').trim(),
    arrivalCrates: Number(data.arrivalCrates) || 0,
    items,
    totalQtySold,
    totalRealizedRevenue: Number(data.totalRealizedRevenue) || 0,
    totalReportedGross: gross,
    totalBrokingProfit: Number(data.totalBrokingProfit) || 0,
    averageRate: avgRate,
    
    // Dynamic line-item expenses (Transport, Ice, Coolie, Storage, Lorry Bhada, etc.)
    expenses: Array.isArray(data.expenses)
      ? data.expenses.map((e, idx) => ({
          id: Number(e.id) || idx + 1,
          name: String(e.name || '').trim(),
          amount: Number(e.amount) || 0
        }))
      : [],
    totalExpenses: totalExp,

    // Consignment Linkage
    consignmentId: data.consignmentId ? Number(data.consignmentId) : null,
    consignmentIds: Array.isArray(data.consignmentIds) ? data.consignmentIds.map(Number).filter(n => !isNaN(n)) : (data.consignmentId ? [Number(data.consignmentId)] : []),

    // Commission structure
    commissionType: data.commissionType || 'percent', // 'percent' or 'flat_per_crate' or 'fixed'
    commissionRate: (data.commissionRate !== undefined && data.commissionRate !== null && data.commissionRate !== '') ? Number(data.commissionRate) : 0,
    commissionAmount: commAmt,

    // Adjustments (+ / -) e.g. + 1170
    adjustments: adj,

    // Consignment Net Proceed
    netConsignmentAmount: netProceed,
    netPayableToDealer: netProceed,

    // Continuous Ledger Details
    previousBalance: prevBal,
    totalBalanceDue: totalBal,
    cashPaidToday: cashPaid,
    cashPaidPayee: String(data.cashPaidPayee || '').trim(), // e.g. 'Cash Paid to DRL (Driver) / Me / JoJo'
    closingBalance: closingBal,

    unsoldCratesCarriedForward: Number(data.unsoldCratesCarriedForward) || 0,
    notes: String(data.notes || ''),
    created: Number(data.created) || now,
    updated: now
  };
}

function normalizePayment(data) {
  const now = Date.now();
  return {
    id: Number(data.id) || now,
    paymentNo: String(data.paymentNo || `PAY-${now}`).trim(),
    date: data.date || new Date().toISOString().split('T')[0],
    contactId: Number(data.contactId) || 0,
    contactName: String(data.contactName || '').trim(),
    // 'DEALER_PAYMENT' (we pay dealer), 'BUYER_COLLECTION' (buyer pays us), 'CONTRA_ADJUSTMENT' (offsetting dual-role balances)
    type: data.type || 'DEALER_PAYMENT',
    amount: Number(data.amount) || 0,
    // Settlement discount / Kasar (e.g. paying 100k, reducing balance by 8,250 -> 250 discount)
    settlementDiscount: Number(data.settlementDiscount) || 0,
    paymentMode: data.paymentMode || 'Cash', // 'Cash', 'Bank Transfer', 'UPI', 'Cheque'
    referenceNo: String(data.referenceNo || '').trim(), // Cheque No, UTR, Txn ID
    bankName: String(data.bankName || '').trim(),
    bankAccountId: Number(data.bankAccountId) || null,
    paymentDate: data.paymentDate || data.date || '',
    notes: String(data.notes || ''),
    created: Number(data.created) || now,
    updated: now
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// BALANCE RECOMPUTATION & DUAL-ROLE LEDGER LOGIC
// ─────────────────────────────────────────────────────────────────────────────

function getSaleImmediateCashPaid(s) {
  if (Number(s.amountPaid) > 0) return Number(s.amountPaid);
  if (s.paymentType === 'Cash' && Number(s.closingBalance) === 0) return Number(s.total) || 0;
  return 0;
}

async function getContactFinancials(contactId) {
  const database = await connectDb();
  const cId = Number(contactId);

  const contact = await database.collection('contacts').findOne({ id: cId });
  const openingPayable = Number(contact?.openingPayable || (contact?.openingBalanceType === 'payable' ? contact?.openingBalance : 0)) || 0;
  const openingReceivable = Number(contact?.openingReceivable || (contact?.openingBalanceType === 'receivable' ? contact?.openingBalance : 0)) || 0;

  // 1. Dealer Payable: Generated from Dealer Settlements (Patiya) + Opening Payable (We Owe Them)
  const settlements = await database.collection('settlements').find({ dealerId: cId }).toArray();
  const totalSettlementCredited = settlements.reduce((sum, s) => sum + (Number(s.netPayableToDealer) || 0), 0);

  // 2. Buyer Receivable: Generated from Sales where this contact bought items + Opening Receivable (They Owe Us)
  const sales = await database.collection('sales').find({
    $or: [
      { buyerId: cId },
      { buyerName: new RegExp(`^${(contact?.name || '').trim()}$`, 'i') }
    ]
  }).toArray();

  const totalPurchasedGoods = sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
  const totalImmediateCashPaid = sales.reduce((sum, s) => sum + getSaleImmediateCashPaid(s), 0);
  const totalBadDebtLoss = sales.reduce((sum, s) => {
    if (s.isBadDebt) return sum + (Number(s.total) || 0);
    return sum;
  }, 0);

  // 3. Payments made to dealer
  const payments = await database.collection('payments').find({ contactId: cId }).toArray();
  
  let totalPaidToDealer = 0;
  let totalDealerDiscounts = 0;
  let totalCollectedFromBuyer = 0;
  let totalBuyerDiscounts = 0;
  let totalContraAdjustments = 0;

  for (const p of payments) {
    const amt = Number(p.amount) || 0;
    const disc = Number(p.settlementDiscount) || 0;
    if (p.type === 'DEALER_PAYMENT') {
      totalPaidToDealer += amt;
      totalDealerDiscounts += disc;
    } else if (p.type === 'BUYER_COLLECTION') {
      totalCollectedFromBuyer += amt;
      totalBuyerDiscounts += disc;
    } else if (p.type === 'CONTRA_ADJUSTMENT') {
      totalContraAdjustments += amt;
    }
  }

  // Dealer Balance: What we owe them
  const payableBalance = Math.max(0, (totalSettlementCredited + openingPayable) - totalPaidToDealer - totalDealerDiscounts - totalContraAdjustments);

  // Buyer Balance: What they owe us (active receivable excluding written off bad debt)
  const rawReceivable = Math.max(0, (totalPurchasedGoods + openingReceivable) - totalImmediateCashPaid - totalCollectedFromBuyer - totalBuyerDiscounts - totalContraAdjustments);
  const receivableBalance = Math.max(0, rawReceivable - totalBadDebtLoss);

  // Net Balance: (+ve means we owe them, -ve means they owe us)
  const netBalance = payableBalance - receivableBalance;

  // Check Overdue Status
  const creditPeriod = Number(contact?.creditPeriod) || 0;
  const isBypassed = (Number(contact?.creditLimit) === -1 && Number(contact?.creditPeriod) === -1) || !!contact?.bypassCreditCheck;
  let isOverdue = false;
  let daysOverdue = 0;

  if (!isBypassed && receivableBalance > 0 && creditPeriod > 0) {
    const unpaidCreditSales = sales.filter(s => s.paymentType === 'Credit' && !s.isBadDebt);
    const now = Date.now();
    for (const s of unpaidCreditSales) {
      const saleDate = new Date(s.date).getTime();
      const elapsedDays = Math.floor((now - saleDate) / (1000 * 60 * 60 * 24));
      if (elapsedDays > creditPeriod) {
        isOverdue = true;
        daysOverdue = Math.max(daysOverdue, elapsedDays - creditPeriod);
      }
    }
  }

  return {
    payableBalance,
    receivableBalance,
    rawReceivable,
    openingPayable,
    openingReceivable,
    openingBalance: contact?.openingBalance || Math.max(openingReceivable, openingPayable),
    openingBalanceType: contact?.openingBalanceType || (openingPayable > 0 ? 'payable' : 'receivable'),
    badDebtAmount: totalBadDebtLoss,
    isBadDebtDefaulter: !!contact?.isBadDebtDefaulter,
    badDebtReason: contact?.badDebtReason || '',
    netBalance,
    isOverdue: isOverdue && !contact?.isBadDebtDefaulter,
    daysOverdue,
    totalSettlementCredited,
    totalPurchasedGoods,
    totalPaidToDealer,
    totalDealerDiscounts,
    totalCollectedFromBuyer,
    totalBuyerDiscounts,
    totalContraAdjustments
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// INVENTORY & STOCK TRACKING
// ─────────────────────────────────────────────────────────────────────────────

async function getLiveStockSummary(todayParam = '') {
  const database = await connectDb();
  const consignments = await database.collection('consignments').find({}).toArray();
  const nowLocal = new Date();
  const localToday = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
  const todayStr = todayParam || localToday;

  const productMap = {}; // varietyName -> { totalCrates, totalKg, byDealer: { [dealerName]: { crates, kg, percentOfWeight, percentOfCrates, consignmentNo, date } } }

  for (const c of consignments) {
    const isInGodown = (c.date && c.date < todayStr) || !!c.movedToGodown;
    if (!isInGodown) continue;
    for (const it of (c.items || [])) {
      const uCrates = Number(it.unsoldCrates) || 0;
      let uKg = Number(it.unsoldWeightKg) || 0;
      const isKgItem = c.isKg || it.unit === 'KG' || it.unit === 'Kg';
      if (!isKgItem && uCrates <= 0) {
        uKg = 0;
      }

      // Do not include if crates are sold (0 crates and 0 kg)
      if (uCrates <= 0 && uKg <= 0) {
        continue;
      }

      const v = it.variety || 'General';

      if (!productMap[v]) {
        productMap[v] = {
          variety: v,
          totalCrates: 0,
          totalKg: 0,
          byDealer: {}
        };
      }

      productMap[v].totalCrates += uCrates;
      productMap[v].totalKg += uKg;

      const dName = c.dealerName || 'Unknown Dealer';
      if (!productMap[v].byDealer[dName]) {
        productMap[v].byDealer[dName] = {
          dealerId: c.dealerId,
          crates: 0,
          kg: 0,
          consignmentNo: c.consignmentNo || ('#' + c.id),
          date: c.date || '',
          vehicleNo: c.vehicleNo || ''
        };
      }
      productMap[v].byDealer[dName].crates += uCrates;
      productMap[v].byDealer[dName].kg += uKg;
    }
  }

  // Filter out any varieties with 0 live stock
  const activeStock = Object.values(productMap).filter(p => p.totalCrates > 0 || p.totalKg > 0);

  // Compute contribution percentages and ensure zero-crate dealers are excluded
  for (const p of activeStock) {
    const liveDealers = {};
    for (const [name, d] of Object.entries(p.byDealer)) {
      if (d.crates > 0 || d.kg > 0) {
        d.percentOfWeight = p.totalKg > 0 ? Number(((d.kg / p.totalKg) * 100).toFixed(1)) : 0;
        d.percentOfCrates = p.totalCrates > 0 ? Number(((d.crates / p.totalCrates) * 100).toFixed(1)) : 0;
        liveDealers[name] = d;
      }
    }
    p.byDealer = liveDealers;
  }

  return activeStock.filter(p => Object.keys(p.byDealer).length > 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// DAYBOOK & CASH/BANK BOOK
// ─────────────────────────────────────────────────────────────────────────────

async function getDaybook(dateStr) {
  const targetDate = dateStr || new Date().toISOString().split('T')[0];
  const database = await connectDb();

  const entries = [];

  // 1. Inward Lorry Bhada (Cash Out)
  const consignments = await database.collection('consignments').find({ date: targetDate }).toArray();
  for (const c of consignments) {
    if (Number(c.lorryBhada) > 0) {
      entries.push({
        id: `LB-${c.id}`,
        time: 'Morning',
        type: 'LORRY_BHADA',
        category: 'Cash Out',
        description: `Lorry Bhada to driver (${c.vehicleNo}) - Dealer: ${c.dealerName}`,
        mode: c.lorryBhadaMode || 'Cash',
        inflow: 0,
        outflow: Number(c.lorryBhada)
      });
    }
  }

  // 2. Daily Sales (Cash In for cash sales)
  const sales = await database.collection('sales').find({ date: targetDate }).toArray();
  for (const s of sales) {
    const amt = getSaleImmediateCashPaid(s);
    if (amt > 0) {
      entries.push({
        id: `SALE-${s.id}`,
        time: s.time || '06:00',
        type: 'SALE_COLLECTION',
        category: 'Cash In',
        description: `Cash Sale Bill #${s.billNo} - Buyer: ${s.buyerName}`,
        mode: s.paymentMode || 'Cash',
        inflow: amt,
        outflow: 0
      });
    }
  }

  // 3. Payments and Collections
  const payments = await database.collection('payments').find({ date: targetDate }).toArray();
  for (const p of payments) {
    if (p.type === 'DEALER_PAYMENT') {
      entries.push({
        id: `PAY-${p.id}`,
        time: 'Settlement',
        type: 'DEALER_PAYMENT',
        category: 'Cash Out',
        description: `Payment to Dealer: ${p.contactName} (${p.paymentMode})`,
        mode: p.paymentMode,
        inflow: 0,
        outflow: Number(p.amount)
      });
    } else if (p.type === 'BUYER_COLLECTION') {
      entries.push({
        id: `COL-${p.id}`,
        time: 'Collection',
        type: 'BUYER_COLLECTION',
        category: 'Cash In',
        description: `Payment Collection from Buyer: ${p.contactName} (${p.paymentMode})`,
        mode: p.paymentMode,
        inflow: Number(p.amount),
        outflow: 0
      });
    }
  }

  // 4. Custom manual daybook entries
  const manualEntries = await database.collection('daybook').find({ date: targetDate }).toArray();
  for (const m of manualEntries) {
    entries.push(m);
  }

  // Calculate totals
  let totalCashIn = 0;
  let totalCashOut = 0;
  let totalBankIn = 0;
  let totalBankOut = 0;

  for (const e of entries) {
    const isCash = String(e.mode || '').toLowerCase() === 'cash';
    if (isCash) {
      totalCashIn += Number(e.inflow) || 0;
      totalCashOut += Number(e.outflow) || 0;
    } else {
      totalBankIn += Number(e.inflow) || 0;
      totalBankOut += Number(e.outflow) || 0;
    }
  }

  return {
    date: targetDate,
    entries,
    summary: {
      cashIn: totalCashIn,
      cashOut: totalCashOut,
      netCashChange: totalCashIn - totalCashOut,
      bankIn: totalBankIn,
      bankOut: totalBankOut,
      netBankChange: totalBankIn - totalBankOut
    }
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// BANK ACCOUNTS & TREASURY CASH/BANK LEDGER
// ─────────────────────────────────────────────────────────────────────────────

function getDefaultBankAccounts() {
  return [
    {
      id: 1,
      accountName: "HDFC Kasimedu Current A/c",
      bankName: "HDFC Bank",
      accountNumber: "50200084729103",
      ifscCode: "HDFC0000124",
      accountType: "Current",
      upiId: "alhaseena@hdfcbank",
      branch: "Royapuram / Kasimedu",
      openingBalance: 250000,
      isActive: true,
      created: 1791076627149
    },
    {
      id: 2,
      accountName: "SBI Harbor Branch",
      bankName: "State Bank of India",
      accountNumber: "38920194821",
      ifscCode: "SBIN0001842",
      accountType: "Current",
      upiId: "alhaseenafoods@sbi",
      branch: "Kasimedu Harbor",
      openingBalance: 120000,
      isActive: true,
      created: 1791076627150
    }
  ];
}

async function getTreasuryOverview() {
  const database = await connectDb();
  let accounts = null;
  if (useLocalStorage) {
    accounts = readJsonFile('bank_accounts.json', null);
  } else {
    accounts = await database.collection('bank_accounts').find({}).toArray();
  }
  if (accounts === null || !Array.isArray(accounts)) {
    accounts = getDefaultBankAccounts();
    if (useLocalStorage) {
      writeJsonFile('bank_accounts.json', accounts);
    } else {
      await database.collection('bank_accounts').insertMany(accounts);
    }
  }

  const treasuryTxns = useLocalStorage ? readJsonFile('treasury_transactions.json', []) : await database.collection('treasury_transactions').find({}).toArray();
  const payments = await database.collection('payments').find({}).toArray();
  const sales = await database.collection('sales').find({}).toArray();
  const consignments = await database.collection('consignments').find({}).toArray();

  const enrichedAccounts = accounts.map(acc => {
    let balance = Number(acc.openingBalance) || 0;
    let totalIn = 0;
    let totalOut = 0;

    for (const p of payments) {
      const isThisBank = (p.bankAccountId && Number(p.bankAccountId) === Number(acc.id)) || 
                         (!p.bankAccountId && p.bankName && p.bankName.toLowerCase().includes(acc.bankName.toLowerCase()));
      if (['Bank Transfer', 'UPI', 'Cheque'].includes(p.paymentMode) && isThisBank) {
        const amt = Number(p.amount) || 0;
        if (p.type === 'BUYER_COLLECTION') {
          balance += amt;
          totalIn += amt;
        } else if (p.type === 'DEALER_PAYMENT') {
          balance -= amt;
          totalOut += amt;
        }
      }
    }

    for (const tx of treasuryTxns) {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'BANK_IN' && Number(tx.accountId) === Number(acc.id)) {
        balance += amt;
        totalIn += amt;
      } else if (tx.type === 'BANK_OUT' && Number(tx.accountId) === Number(acc.id)) {
        balance -= amt;
        totalOut += amt;
      } else if (tx.type === 'CONTRA') {
        if (Number(tx.toAccountId) === Number(acc.id)) {
          balance += amt;
          totalIn += amt;
        }
        if (Number(tx.accountId) === Number(acc.id)) {
          balance -= amt;
          totalOut += amt;
        }
      }
    }

    return {
      ...acc,
      currentBalance: balance,
      totalIn,
      totalOut
    };
  });

  const settings = (useLocalStorage ? readJsonFile('settings.json', null) : await database.collection('settings').findOne({ _id: 'app_settings' })) || getDefaultSettings();
  const openingCash = settings && settings.openingCashInHand !== undefined ? Number(settings.openingCashInHand) : 0;

  let cashInHandBalance = openingCash;
  let cashInTotal = 0;
  let cashOutTotal = 0;

  for (const s of sales) {
    const amt = getSaleImmediateCashPaid(s);
    if (amt > 0) {
      cashInHandBalance += amt;
      cashInTotal += amt;
    }
  }

  for (const p of payments) {
    if (p.paymentMode === 'Cash') {
      const amt = Number(p.amount) || 0;
      if (p.type === 'BUYER_COLLECTION') {
        cashInHandBalance += amt;
        cashInTotal += amt;
      } else if (p.type === 'DEALER_PAYMENT') {
        cashInHandBalance -= amt;
        cashOutTotal += amt;
      }
    }
  }

  for (const c of consignments) {
    if (c.lorryBhadaMode !== 'Bank' && Number(c.lorryBhada) > 0) {
      const amt = Number(c.lorryBhada) || 0;
      cashInHandBalance -= amt;
      cashOutTotal += amt;
    }
  }

  for (const tx of treasuryTxns) {
    const amt = Number(tx.amount) || 0;
    if (tx.accountId === 'cash_in_hand') {
      if (tx.type === 'CASH_IN') {
        cashInHandBalance += amt;
        cashInTotal += amt;
      } else if (tx.type === 'CASH_OUT') {
        cashInHandBalance -= amt;
        cashOutTotal += amt;
      } else if (tx.type === 'CONTRA') {
        cashInHandBalance -= amt;
        cashOutTotal += amt;
      }
    } else if (tx.type === 'CONTRA' && tx.toAccountId === 'cash_in_hand') {
      cashInHandBalance += amt;
      cashInTotal += amt;
    }
  }

  const totalBankBalance = enrichedAccounts.reduce((sum, a) => sum + (a.currentBalance || 0), 0);
  const totalLiquidFunds = cashInHandBalance + totalBankBalance;

  return {
    accounts: enrichedAccounts,
    cashInHand: {
      id: 'cash_in_hand',
      name: 'Cash in Hand (Physical Drawer)',
      openingBalance: openingCash,
      currentBalance: cashInHandBalance,
      totalIn: cashInTotal,
      totalOut: cashOutTotal
    },
    totalBankBalance,
    totalLiquidFunds
  };
}

async function getTreasuryTransactions() {
  const overview = await getTreasuryOverview();
  const database = await connectDb();

  const treasuryTxns = useLocalStorage ? readJsonFile('treasury_transactions.json', []) : await database.collection('treasury_transactions').find({}).toArray();
  const payments = await database.collection('payments').find({}).toArray();
  const consignments = await database.collection('consignments').find({}).toArray();
  const sales = await database.collection('sales').find({}).toArray();

  const accountsMap = {};
  for (const a of overview.accounts) {
    accountsMap[a.id] = a.accountName;
  }
  accountsMap['cash_in_hand'] = 'Cash in Hand (Drawer)';

  const allList = [];

  for (const t of treasuryTxns) {
    const isContra = t.type === 'CONTRA';
    const isIn = t.type === 'CASH_IN' || t.type === 'BANK_IN';
    const isOut = t.type === 'CASH_OUT' || t.type === 'BANK_OUT';

    let accountName = accountsMap[t.accountId] || (t.accountId === 'cash_in_hand' ? 'Cash in Hand (Drawer)' : 'Treasury Account');
    let toAccountName = isContra ? (accountsMap[t.toAccountId] || (t.toAccountId === 'cash_in_hand' ? 'Cash in Hand (Drawer)' : 'Target Account')) : '';

    allList.push({
      id: `TRX-${t.id}`,
      rawId: t.id,
      date: t.date || new Date(t.created || Date.now()).toISOString().split('T')[0],
      time: t.time || '10:00 AM',
      type: t.type,
      flow: isContra ? 'CONTRA' : (isIn ? 'IN' : 'OUT'),
      accountId: t.accountId,
      accountName,
      toAccountId: t.toAccountId || null,
      toAccountName,
      amount: Number(t.amount) || 0,
      inflow: isIn ? Number(t.amount) || 0 : (isContra ? Number(t.amount) || 0 : 0),
      outflow: isOut ? Number(t.amount) || 0 : 0,
      category: t.category || (isContra ? 'Internal Contra Transfer' : (isIn ? 'General Inflow' : 'General Expense')),
      referenceNo: t.referenceNo || '',
      contactName: t.contactName || '',
      notes: t.notes || (isContra ? `Transferred from ${accountName} to ${toAccountName}` : ''),
      isManual: true,
      created: t.created || Date.now()
    });
  }

  for (const p of payments) {
    const isCash = p.paymentMode === 'Cash';
    const isBuyerCol = p.type === 'BUYER_COLLECTION';
    const isDealerPay = p.type === 'DEALER_PAYMENT';
    if (!isBuyerCol && !isDealerPay) continue;

    let accId = isCash ? 'cash_in_hand' : (p.bankAccountId || null);
    if (!accId && !isCash && p.bankName) {
      const match = overview.accounts.find(a => a.bankName.toLowerCase().includes(p.bankName.toLowerCase()));
      if (match) accId = match.id;
    }
    if (!accId && !isCash && overview.accounts.length > 0) {
      accId = overview.accounts[0].id;
    }

    const accName = accId ? (accountsMap[accId] || p.bankName || 'Bank') : (isCash ? 'Cash in Hand (Drawer)' : 'Bank');
    const amt = Number(p.amount) || 0;

    allList.push({
      id: `PAY-${p.id}`,
      rawId: p.id,
      date: p.date || (p.created ? new Date(p.created).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]),
      time: p.time || 'Trade',
      type: isBuyerCol ? (isCash ? 'CASH_IN' : 'BANK_IN') : (isCash ? 'CASH_OUT' : 'BANK_OUT'),
      flow: isBuyerCol ? 'IN' : 'OUT',
      accountId: accId || (isCash ? 'cash_in_hand' : 'bank'),
      accountName: accName,
      amount: amt,
      inflow: isBuyerCol ? amt : 0,
      outflow: isDealerPay ? amt : 0,
      category: isBuyerCol ? 'Buyer Collection' : 'Dealer Payout',
      referenceNo: p.referenceNo || '',
      contactName: p.contactName || '',
      notes: p.notes || (isBuyerCol ? `Collection from ${p.contactName} (${p.paymentMode})` : `Payout to ${p.contactName} (${p.paymentMode})`),
      isManual: false,
      created: p.created || Date.now()
    });
  }

  for (const c of consignments) {
    if (Number(c.lorryBhada) > 0) {
      const amt = Number(c.lorryBhada);
      const isBank = c.lorryBhadaMode === 'Bank';
      const accId = isBank && overview.accounts[0] ? overview.accounts[0].id : 'cash_in_hand';
      const accName = accountsMap[accId] || 'Cash in Hand (Drawer)';

      allList.push({
        id: `LB-${c.id}`,
        rawId: c.id,
        date: c.date,
        time: 'Morning',
        type: isBank ? 'BANK_OUT' : 'CASH_OUT',
        flow: 'OUT',
        accountId: accId,
        accountName: accName,
        amount: amt,
        inflow: 0,
        outflow: amt,
        category: 'Advance Lorry Bhada',
        referenceNo: c.vehicleNo || '',
        contactName: c.dealerName || '',
        notes: `Freight paid to driver (${c.vehicleNo}) - Dealer: ${c.dealerName}`,
        isManual: false,
        created: c.created || Date.now()
      });
    }
  }

  for (const s of sales) {
    const amt = getSaleImmediateCashPaid(s);
    if (amt > 0) {
      allList.push({
          id: `SALE-${s.id}`,
          rawId: s.id,
          date: s.date,
          time: s.time || 'Market',
          type: 'CASH_IN',
          flow: 'IN',
          accountId: 'cash_in_hand',
          accountName: 'Cash in Hand (Drawer)',
          amount: amt,
          inflow: amt,
          outflow: 0,
          category: 'Market Cash Sale',
          referenceNo: `Bill #${s.billNo}`,
          contactName: s.buyerName || '',
          notes: `Fast cash sale to ${s.buyerName} - Bill #${s.billNo}`,
          isManual: false,
          created: s.created || Date.now()
        });
    }
  }

  allList.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.created || 0) - (a.created || 0);
  });

  return allList;
}

// ─────────────────────────────────────────────────────────────────────────────
// STATEMENT GENERATOR (PURCHASES ONLY, SALES ONLY, OR COMBINED)
// ─────────────────────────────────────────────────────────────────────────────

async function getContactFullStatement(contactId, mode = 'all') {
  const database = await connectDb();
  const cId = Number(contactId);
  const contact = await database.collection('contacts').findOne({ id: cId });
  if (!contact) return null;

  const rows = [];
  const openingPayable = Number(contact?.openingPayable || (contact?.openingBalanceType === 'payable' ? contact?.openingBalance : 0)) || 0;
  const openingReceivable = Number(contact?.openingReceivable || (contact?.openingBalanceType === 'receivable' ? contact?.openingBalance : 0)) || 0;
  const createdDateStr = contact.created ? new Date(contact.created).toISOString().split('T')[0] : '2026-01-01';

  if (openingReceivable > 0 && (mode === 'all' || mode === 'purchases_only')) {
    rows.push({
      id: `OPN-${contact.id}`,
      date: createdDateStr,
      type: 'OPENING_BALANCE',
      ref: 'OPENING',
      description: 'Opening Balance (B/F - Previous Balance Owed to Us)',
      crates: 0,
      rate: 0,
      debit: openingReceivable,
      credit: 0,
      notes: 'Initial opening balance'
    });
  }

  if (openingPayable > 0 && (mode === 'all' || mode === 'sales_only')) {
    rows.push({
      id: `OPN-${contact.id}`,
      date: createdDateStr,
      type: 'OPENING_BALANCE',
      ref: 'OPENING',
      description: 'Opening Balance (B/F - Previous Balance We Owe)',
      crates: 0,
      rate: 0,
      debit: 0,
      credit: openingPayable,
      notes: 'Initial opening balance'
    });
  }

  // Inward Consignments (Fish Arrivals) - For Dealers
  if (mode === 'all' || mode === 'sales_only') {
    const consignments = await database.collection('consignments').find({
      $or: [
        { dealerId: cId },
        { dealerName: new RegExp(`^${contact.name.trim()}$`, 'i') }
      ]
    }).toArray();
    for (const c of consignments) {
      const items = Array.isArray(c.items) ? c.items : [];
      const totalCrates = items.reduce((s, it) => s + (Number(it.crates) || 0), 0);
      const isKgArrival = c.isKg || items.some(it => Number(it.kgPerCrate) > 0 || Number(it.weightKg) > 0);
      const totalWeightKg = items.reduce((s, it) => s + (Number(it.weightKg) || ((Number(it.crates) || 0) * (Number(it.kgPerCrate) || 0)) || 0), 0);
      const uniqueVarieties = [...new Set(items.map(it => it.variety).filter(Boolean))];
      const fishText = uniqueVarieties.length > 0 ? ` (${uniqueVarieties.join(', ')})` : '';
      let descArrival = `Fish Arrival: ${totalCrates} Box`;
      if (isKgArrival && totalWeightKg > 0) {
        descArrival = `Fish Arrival: ${totalCrates} Box (${totalWeightKg.toLocaleString('en-IN')} KG)`;
      }
      descArrival += fishText;
      rows.push({
        id: `CON-${c.id}`,
        date: c.date,
        type: 'CONSIGNMENT_INWARD',
        ref: c.consignmentNo,
        description: descArrival,
        crates: totalCrates,
        rate: 0,
        debit: 0,
        credit: 0,
        brokingProfit: 0,
        notes: ''
      });
    }

    // Settlements (Patiya) - Credits Dealer
    const settlements = await database.collection('settlements').find({ dealerId: cId }).toArray();
    for (const s of settlements) {
      const items = Array.isArray(s.items) ? s.items : [];
      const isKgSettlement = s.isKg || items.some(it => String(it.unit || '').toUpperCase() === 'KG' || it.isKg);
      const repRate = (items[0] && items[0].reportedRate) || (s.totalQtySold > 0 ? Math.round((s.totalReportedGross || 0) / s.totalQtySold) : 0);
      const netCredit = Math.ceil(Number(s.netPayableToDealer) || Number(s.netConsignmentAmount) || 0);
      const totalBoxes = s.totalQtySold || items.reduce((sum, it) => sum + (Number(it.qtySold) || 0), 0);
      let descSettlement = `Fish Sold (${totalBoxes} Box)`;
      if (isKgSettlement) {
        descSettlement = s.arrivalCrates ? `Fish Sold (${s.arrivalCrates} Box - ${totalBoxes.toLocaleString('en-IN')} KG)` : `Fish Sold (${totalBoxes.toLocaleString('en-IN')} KG)`;
      }
      rows.push({
        id: `SET-${s.id}`,
        date: s.date,
        type: 'SETTLEMENT_PATIYA',
        ref: s.settlementNo,
        description: descSettlement,
        crates: totalBoxes,
        rate: repRate || 0,
        debit: 0,
        credit: netCredit,
        brokingProfit: s.totalBrokingProfit || 0,
        notes: '',
        items: items,
        expenses: s.expenses || [],
        commissionAmount: s.commissionAmount || 0,
        commissionRate: s.commissionRate || 0,
        totalReportedGross: s.totalReportedGross || 0
      });
    }
  }

  // Purchases made by contact (Goods bought from broker) - Debits Buyer
  if (mode === 'all' || mode === 'purchases_only') {
    const sales = await database.collection('sales').find({ buyerId: cId }).toArray();
    for (const s of sales) {
      const lines = Array.isArray(s.lines) ? s.lines : [];
      const isBad = !!s.isBadDebt;
      const totalBoxes = lines.reduce((acc, l) => acc + (Number(l.crates) || Number(l.qty) || 0), 0);
      const hasKg = lines.some(l => String(l.unit || '').toUpperCase() === 'KG' || Number(l.kgPerCrate) > 0);
      let descPurchase = `Fish Bought (${totalBoxes} Box)`;
      if (hasKg) {
        const totalKg = lines.reduce((acc, l) => acc + (Number(l.qty) || ((Number(l.crates) || 0) * (Number(l.kgPerCrate) || 0)) || 0), 0);
        if (totalKg > 0) {
          descPurchase = `Fish Bought (${totalBoxes} Box - ${totalKg.toLocaleString('en-IN')} KG)`;
        }
      }
      rows.push({
        id: `SAL-${s.id}`,
        date: s.date,
        type: 'GOODS_PURCHASED',
        ref: s.billNo,
        description: descPurchase,
        crates: totalBoxes,
        rate: lines[0]?.rate || 0,
        debit: Number(s.total) || 0,
        credit: 0,
        isBadDebt: isBad,
        notes: isBad ? 'MARKED AS BAD DEBT' : (s.paymentType || ''),
        lines: lines
      });

      const immPaid = getSaleImmediateCashPaid(s);
      if (immPaid > 0) {
        rows.push({
          id: `SAL-PAY-${s.id}`,
          date: s.date,
          type: 'BUYER_COLLECTION',
          ref: s.billNo,
          description: `Cash Paid on Bill #${s.billNo}`,
          crates: 0,
          rate: 0,
          debit: 0,
          credit: immPaid,
          notes: 'Immediate payment at sale'
        });
      }
    }
  }

  // Payments & Collections (Separate cash paid from discount)
  const payments = await database.collection('payments').find({ contactId: cId }).toArray();
  for (const p of payments) {
    if (p.type === 'DEALER_PAYMENT' && (mode === 'all' || mode === 'sales_only')) {
      const paidAmt = Number(p.amount) || 0;
      const discountAmt = Number(p.settlementDiscount) || 0;
      if (paidAmt > 0) {
        rows.push({
          id: `PAY-${p.id}`,
          date: p.date,
          type: 'DEALER_PAYMENT',
          ref: p.paymentNo,
          description: p.paymentMode === 'Cash' ? 'Cash Paid' : `Payment Paid (${p.paymentMode || 'Cash'})`,
          crates: 0,
          rate: 0,
          debit: paidAmt,
          credit: 0,
          notes: ''
        });
      }
      if (discountAmt > 0) {
        rows.push({
          id: `DISC-${p.id}`,
          date: p.date,
          type: 'DISCOUNT',
          ref: p.paymentNo,
          description: 'Discount',
          crates: 0,
          rate: 0,
          debit: discountAmt,
          credit: 0,
          notes: ''
        });
      }
    } else if (p.type === 'BUYER_COLLECTION' && (mode === 'all' || mode === 'purchases_only')) {
      const collectedAmt = Number(p.amount) || 0;
      const discountAmt = Number(p.settlementDiscount) || 0;
      if (collectedAmt > 0) {
        rows.push({
          id: `COL-${p.id}`,
          date: p.date,
          type: 'BUYER_COLLECTION',
          ref: p.paymentNo,
          description: p.paymentMode === 'Cash' ? 'Cash Received' : `Payment Received (${p.paymentMode || 'Cash'})`,
          crates: 0,
          rate: 0,
          debit: 0,
          credit: collectedAmt,
          notes: ''
        });
      }
      if (discountAmt > 0) {
        rows.push({
          id: `DISC-${p.id}`,
          date: p.date,
          type: 'DISCOUNT',
          ref: p.paymentNo,
          description: 'Discount Given',
          crates: 0,
          rate: 0,
          debit: 0,
          credit: discountAmt,
          notes: ''
        });
      }
    } else if (p.type === 'CONTRA_ADJUSTMENT' && mode === 'all') {
      rows.push({
        id: `CNT-${p.id}`,
        date: p.date,
        type: 'CONTRA_ADJUSTMENT',
        ref: p.paymentNo,
        description: `Balance Adjustment (Contra)`,
        crates: 0,
        rate: 0,
        debit: Number(p.amount),
        credit: Number(p.amount),
        notes: 'Net balance offset'
      });
    }
  }

  // Sort rows chronologically, keeping arrivals before sales, sales before payments
  const typePriority = {
    'OPENING_BALANCE': 0,
    'CONSIGNMENT_INWARD': 1,
    'SETTLEMENT_PATIYA': 2,
    'GOODS_PURCHASED': 3,
    'DEALER_PAYMENT': 4,
    'DISCOUNT': 5,
    'BUYER_COLLECTION': 6,
    'CONTRA_ADJUSTMENT': 7
  };

  rows.sort((a, b) => {
    const timeA = new Date(a.date).getTime() || 0;
    const timeB = new Date(b.date).getTime() || 0;
    if (timeA !== timeB) return timeA - timeB;
    return (typePriority[a.type] || 9) - (typePriority[b.type] || 9);
  });

  // Compute running balance
  let runningBalance = 0;
  for (const r of rows) {
    if (r.type === 'CONSIGNMENT_INWARD') {
      r.runningBalance = runningBalance;
    } else {
      runningBalance += (r.credit - r.debit);
      r.runningBalance = runningBalance;
    }
  }

  const financials = await getContactFinancials(cId);

  return {
    contact,
    financials,
    mode,
    rows
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// HTTP SERVER & API ROUTES
// ─────────────────────────────────────────────────────────────────────────────

function sendJson(res, data, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  let safePath = pathname === '/' ? '/index.html' : pathname;
  safePath = path.normalize(safePath).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(FRONTEND_DIR, safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Fallback to index.html for SPA
    const indexPath = path.join(FRONTEND_DIR, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      });
      return fs.createReadStream(indexPath).pipe(res);
    }
    res.writeHead(404);
    return res.end('Not Found');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0'
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  // CORS Preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    });
    return res.end();
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;
  const searchParams = urlObj.searchParams;

  // ── Health Check & System Diagnostics API ──
  if (req.method === 'GET' && (pathname === '/api/health' || pathname === '/api/status')) {
    const memory = process.memoryUsage();
    const uptimeSec = Math.floor(process.uptime());
    const uptimeFormatted = `${Math.floor(uptimeSec / 3600)}h ${Math.floor((uptimeSec % 3600) / 60)}m ${uptimeSec % 60}s`;

    return sendJson(res, {
      status: 'ok',
      service: 'billify-erp',
      version: '1.0.0',
      uptime: uptimeSec,
      uptimeFormatted,
      database: {
        type: DB_TYPE,
        storage: useLocalStorage ? 'local_json' : 'mongodb_hybrid'
      },
      memory: {
        heapUsedMb: Math.round((memory.heapUsed / 1024 / 1024) * 100) / 100,
        heapTotalMb: Math.round((memory.heapTotal / 1024 / 1024) * 100) / 100,
        rssMb: Math.round((memory.rss / 1024 / 1024) * 100) / 100
      },
      timestamp: new Date().toISOString()
    });
  }

  // ── Auth API ──
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    try {
      const body = await readBody(req);
      const user = String(body.username || '').trim();
      const pass = String(body.password || '').trim();

      if ((user === 'admin' && pass === 'admin123') || (user === '9841021203' && pass === 'Msbdeen@21203')) {
        return sendJson(res, { ok: true, user: { username: user, name: 'M S Bhathrudeen', role: 'admin' } });
      }
      return sendJson(res, { error: 'Invalid username or password' }, 401);
    } catch (e) {
      return sendJson(res, { error: e.message }, 500);
    }
  }

  // ── Contacts API (Dealers & Buyers with Dual-Role) ──
  if (req.method === 'GET' && pathname === '/api/contacts') {
    try {
      const database = await connectDb();
      const contacts = await database.collection('contacts').find({}).sort({ name: 1 }).toArray();

      // Enrich with live financial calculations
      const enriched = [];
      for (const c of contacts) {
        const fin = await getContactFinancials(c.id);
        enriched.push({
          ...c,
          ...fin
        });
      }
      return sendJson(res, enriched);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/contacts') {
    try {
      const body = await readBody(req);
      const contact = normalizeContact(body);
      if (!contact.name) return sendJson(res, { error: 'Contact name is required' }, 400);

      const database = await connectDb();
      await database.collection('contacts').replaceOne({ id: contact.id }, contact, { upsert: true });
      return sendJson(res, contact);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname.startsWith('/api/contacts/') && pathname.endsWith('/bad-debt')) {
    try {
      const parts = pathname.split('/');
      const id = Number(parts[3]);
      const body = await readBody(req);
      const database = await connectDb();
      const isDefaulter = !!body.isBadDebtDefaulter;
      const contact = await database.collection('contacts').findOne({ id });

      await database.collection('contacts').updateOne(
        { id },
        { $set: { isBadDebtDefaulter: isDefaulter, badDebtReason: body.reason || (isDefaulter ? 'Defaulted on credit payment' : ''), updated: Date.now() } }
      );

      // Also update credit sales for this buyer
      const query = contact ? { $or: [{ buyerId: id }, { buyerName: new RegExp(`^${contact.name.trim()}$`, 'i') }] } : { buyerId: id };
      const sales = await database.collection('sales').find(query).toArray();
      for (const s of sales) {
        if (s.paymentType === 'Credit') {
          await database.collection('sales').updateOne(
            { id: s.id },
            { $set: { isBadDebt: isDefaulter, updated: Date.now() } }
          );
        }
      }

      return sendJson(res, { ok: true, isBadDebtDefaulter: isDefaulter });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname.startsWith('/api/sales/') && pathname.endsWith('/bad-debt')) {
    try {
      const parts = pathname.split('/');
      const id = Number(parts[3]);
      const body = await readBody(req);
      const database = await connectDb();
      const isBad = body.isBadDebt !== undefined ? !!body.isBadDebt : true;

      await database.collection('sales').updateOne(
        { id },
        { $set: { isBadDebt: isBad, badDebtReason: body.reason || (isBad ? 'Written off as bad debt' : ''), updated: Date.now() } }
      );
      return sendJson(res, { ok: true, isBadDebt: isBad });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Bulk Delete Contacts
  if (req.method === 'POST' && pathname === '/api/contacts/bulk-delete') {
    try {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(n => !isNaN(n)) : [];
      if (ids.length === 0) return sendJson(res, { error: 'No IDs provided' }, 400);

      const database = await connectDb();
      let deletedCount = 0;
      for (const id of ids) {
        await database.collection('contacts').deleteOne({ id });
        deletedCount++;
      }
      return sendJson(res, { ok: true, count: deletedCount });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname === '/api/contacts') {
    try {
      const database = await connectDb();
      await database.collection('contacts').deleteMany({});
      if (useLocalStorage) {
        writeJsonFile('contacts.json', []);
      }
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/contacts/')) {
    try {
      const id = Number(pathname.split('/').pop());
      const database = await connectDb();
      await database.collection('contacts').deleteOne({ id });
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Statement & Ledger API ──
  if (req.method === 'GET' && pathname.startsWith('/api/contacts/') && pathname.endsWith('/statement')) {
    try {
      const parts = pathname.split('/');
      const id = Number(parts[3]);
      const mode = searchParams.get('mode') || 'all'; // 'all', 'sales_only', 'purchases_only'
      const statement = await getContactFullStatement(id, mode);
      if (!statement) return sendJson(res, { error: 'Contact not found' }, 404);
      return sendJson(res, statement);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Inward Consignments API (Arrivals) ──
  if (req.method === 'GET' && pathname === '/api/consignments') {
    try {
      const database = await connectDb();
      const consignments = await database.collection('consignments').find({}).sort({ date: -1, id: -1 }).toArray();
      return sendJson(res, consignments);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/consignments') {
    try {
      const body = await readBody(req);
      const cons = normalizeConsignment(body);
      if (!cons.dealerName) return sendJson(res, { error: 'Dealer name is required' }, 400);

      const database = await connectDb();

      // Ensure Dealer exists in contacts
      let contact = await database.collection('contacts').findOne({ name: cons.dealerName });
      if (!contact && cons.dealerId) {
        contact = await database.collection('contacts').findOne({ id: cons.dealerId });
      }
      if (!contact) {
        contact = normalizeContact({ name: cons.dealerName, isDealer: true });
        await database.collection('contacts').insertOne(contact);
      }
      cons.dealerId = contact.id;

      await database.collection('consignments').replaceOne({ id: cons.id }, cons, { upsert: true });
      return sendJson(res, cons);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // End of Day: Move remaining unsold crates from today's arrivals into Godown stock
  if (req.method === 'POST' && pathname === '/api/consignments/end-day') {
    try {
      const body = await readBody(req);
      const nowLocal = new Date();
      const localToday = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
      const targetDate = body.date || localToday;

      const database = await connectDb();
      const allCons = await database.collection('consignments').find({}).toArray();
      let movedCount = 0;
      let movedCrates = 0;

      for (const c of allCons) {
        if (!c.date || c.date <= targetDate) {
          const leftCrates = (c.items || []).reduce((s, it) => s + (Number(it.unsoldCrates !== undefined ? it.unsoldCrates : it.crates) || 0), 0);
          if (leftCrates > 0 && !c.movedToGodown) {
            await database.collection('consignments').updateOne(
              { id: c.id },
              { $set: { movedToGodown: true, movedToGodownAt: Date.now(), updated: Date.now() } }
            );
            movedCount++;
            movedCrates += leftCrates;
          }
        }
      }
      return sendJson(res, { ok: true, movedCount, movedCrates, date: targetDate });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Bulk Delete Consignments (Arrivals)
  if (req.method === 'POST' && pathname === '/api/consignments/bulk-delete') {
    try {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(n => !isNaN(n)) : [];
      if (ids.length === 0) return sendJson(res, { error: 'No IDs provided' }, 400);

      const database = await connectDb();
      let deletedCount = 0;
      for (const id of ids) {
        await database.collection('consignments').deleteOne({ id });
        deletedCount++;
      }
      return sendJson(res, { ok: true, count: deletedCount });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname === '/api/consignments') {
    try {
      const database = await connectDb();
      await database.collection('consignments').deleteMany({});
      if (useLocalStorage) {
        writeJsonFile('consignments.json', []);
      }
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/consignments/')) {
    try {
      const id = Number(pathname.split('/').pop());
      const database = await connectDb();
      await database.collection('consignments').deleteOne({ id });
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Daily Market Sales API ──
  if (req.method === 'GET' && pathname === '/api/sales') {
    try {
      const database = await connectDb();
      const sales = await database.collection('sales').find({}).sort({ date: -1, id: -1 }).toArray();
      return sendJson(res, sales);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/sales') {
    try {
      const body = await readBody(req);
      const sale = normalizeSale(body);
      if (!sale.buyerName) return sendJson(res, { error: 'Buyer name is required' }, 400);
      if (!sale.lines || sale.lines.length === 0) return sendJson(res, { error: 'At least one item is required' }, 400);

      const database = await connectDb();

      // Ensure Buyer exists in contacts
      let contact = await database.collection('contacts').findOne({
        name: new RegExp(`^${sale.buyerName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      });
      if (!contact && sale.buyerId) {
        contact = await database.collection('contacts').findOne({ id: sale.buyerId });
      }
      if (!contact) {
        contact = normalizeContact({ name: sale.buyerName, isBuyer: true, phone: sale.buyerPhone });
        await database.collection('contacts').insertOne(contact);
      } else if (!contact.isBuyer) {
        await database.collection('contacts').updateOne(
          { id: contact.id },
          { $set: { isBuyer: true, updated: Date.now() } }
        );
        contact.isBuyer = true;
      }
      sale.buyerId = contact.id;

      // Overdue check (unless cash or explicitly bypassed; credit limit check removed)
      const isBypassed = (Number(contact.creditLimit) === -1 && Number(contact.creditPeriod) === -1) || !!contact.bypassCreditCheck || !!body.bypassCreditCheck;
      if (sale.paymentType === 'Credit' && !isBypassed) {
        const fin = await getContactFinancials(contact.id);
        if (fin.isOverdue) {
          return sendJson(res, {
            error: `Buyer has overdue bills by ${fin.daysOverdue} days! Outstanding: ₹${fin.receivableBalance}. Authorize bypass to proceed.`,
            creditPeriodBreached: true
          }, 400);
        }
      }

      // Check existing sale to handle edits/stock changes
      const existing = await database.collection('sales').findOne({ id: sale.id });
      if (existing) {
        // Revert stock for existing lines
        for (const oldLine of existing.lines) {
          if (oldLine.consignmentId) {
            const cons = await database.collection('consignments').findOne({ id: oldLine.consignmentId });
            if (cons) {
              const lineCrates = Number(oldLine.crates) > 0 ? Number(oldLine.crates) : ((oldLine.unit === 'Crate' || oldLine.unit === 'Box') ? Number(oldLine.qty) : 0);
              const oldIsKg = oldLine.unit === 'Kg' || oldLine.unit === 'KG' || cons.isKg || Number(oldLine.kgPerCrate) > 0;
              const lineKg = oldIsKg ? (Number(oldLine.qty) || (lineCrates * (Number(oldLine.kgPerCrate) || 1))) : (Number(oldLine.crates) > 0 && Number(oldLine.kgPerCrate) > 0 ? Number(oldLine.crates) * Number(oldLine.kgPerCrate) : 0);
              const updatedItems = cons.items.map(it => {
                if (it.variety === oldLine.variety) {
                  return {
                    ...it,
                    unsoldCrates: Math.min(it.crates, (it.unsoldCrates || 0) + lineCrates),
                    unsoldWeightKg: Math.min(it.weightKg, (it.unsoldWeightKg || 0) + lineKg)
                  };
                }
                return it;
              });
              await database.collection('consignments').updateOne({ id: cons.id }, { $set: { items: updatedItems, updated: Date.now() } });
            }
          }
        }
      }

      // Deduct stock from the chosen consignments
      for (const line of sale.lines) {
        if (line.consignmentId) {
          const cons = await database.collection('consignments').findOne({ id: line.consignmentId });
          if (cons) {
            const isKgSale = line.unit === 'Kg' || line.unit === 'KG' || cons.isKg || Number(line.kgPerCrate) > 0;
            const lineCrates = Number(line.crates) > 0 ? Number(line.crates) : ((line.unit === 'Crate' || line.unit === 'Box') ? Number(line.qty) : 0);
            const lineKg = isKgSale ? (Number(line.qty) || (lineCrates * (Number(line.kgPerCrate) || 1))) : (Number(line.crates) > 0 && Number(line.kgPerCrate) > 0 ? Number(line.crates) * Number(line.kgPerCrate) : 0);
            const updatedItems = cons.items.map(it => {
              if (it.variety === line.variety) {
                const remCrates = Math.max(0, (it.unsoldCrates || 0) - lineCrates);
                const remKg = isKgSale ? Math.max(0, (it.unsoldWeightKg || 0) - lineKg) : (remCrates === 0 ? 0 : Math.max(0, (it.unsoldWeightKg || 0) - lineKg));
                return {
                  ...it,
                  unsoldCrates: remCrates,
                  unsoldWeightKg: remKg
                };
              }
              return it;
            });
            await database.collection('consignments').updateOne({ id: cons.id }, { $set: { items: updatedItems, updated: Date.now() } });
          }
        }
      }

      await database.collection('sales').replaceOne({ id: sale.id }, sale, { upsert: true });
      return sendJson(res, sale);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Bulk Delete Sales Bills
  if (req.method === 'POST' && pathname === '/api/sales/bulk-delete') {
    try {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(n => !isNaN(n)) : [];
      if (ids.length === 0) return sendJson(res, { error: 'No IDs provided' }, 400);

      const database = await connectDb();
      let deletedCount = 0;
      for (const id of ids) {
        const sale = await database.collection('sales').findOne({ id });
        if (sale) {
          // Revert stock
          if (Array.isArray(sale.lines)) {
            for (const line of sale.lines) {
              if (line.consignmentId) {
                const cons = await database.collection('consignments').findOne({ id: line.consignmentId });
                if (cons && Array.isArray(cons.items)) {
                  const isKgDel = line.unit === 'Kg' || line.unit === 'KG' || cons.isKg || Number(line.kgPerCrate) > 0;
                  const lineCrates = Number(line.crates) > 0 ? Number(line.crates) : ((line.unit === 'Crate' || line.unit === 'Box') ? Number(line.qty) : 0);
                  const lineKg = isKgDel ? (Number(line.qty) || (lineCrates * (Number(line.kgPerCrate) || 1))) : (Number(line.crates) > 0 && Number(line.kgPerCrate) > 0 ? Number(line.crates) * Number(line.kgPerCrate) : 0);
                  const updatedItems = cons.items.map(it => {
                    if (it.variety === line.variety) {
                      return {
                        ...it,
                        unsoldCrates: Math.min(it.crates, (it.unsoldCrates || 0) + lineCrates),
                        unsoldWeightKg: Math.min(it.weightKg, (it.unsoldWeightKg || 0) + lineKg)
                      };
                    }
                    return it;
                  });
                  await database.collection('consignments').updateOne({ id: cons.id }, { $set: { items: updatedItems, updated: Date.now() } });
                }
              }
            }
          }
          await database.collection('sales').deleteOne({ id });
          deletedCount++;
        }
      }
      return sendJson(res, { ok: true, count: deletedCount });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/sales/')) {
    try {
      const id = Number(pathname.split('/').pop());
      const database = await connectDb();
      const sale = await database.collection('sales').findOne({ id });
      if (sale) {
        // Revert stock
        for (const line of sale.lines) {
          if (line.consignmentId) {
            const cons = await database.collection('consignments').findOne({ id: line.consignmentId });
            if (cons) {
              const isKgDel = line.unit === 'Kg' || line.unit === 'KG' || cons.isKg || Number(line.kgPerCrate) > 0;
              const lineCrates = Number(line.crates) > 0 ? Number(line.crates) : ((line.unit === 'Crate' || line.unit === 'Box') ? Number(line.qty) : 0);
              const lineKg = isKgDel ? (Number(line.qty) || (lineCrates * (Number(line.kgPerCrate) || 1))) : (Number(line.crates) > 0 && Number(line.kgPerCrate) > 0 ? Number(line.crates) * Number(line.kgPerCrate) : 0);
              const updatedItems = cons.items.map(it => {
                if (it.variety === line.variety) {
                  return {
                    ...it,
                    unsoldCrates: Math.min(it.crates, (it.unsoldCrates || 0) + lineCrates),
                    unsoldWeightKg: Math.min(it.weightKg, (it.unsoldWeightKg || 0) + lineKg)
                  };
                }
                return it;
              });
              await database.collection('consignments').updateOne({ id: cons.id }, { $set: { items: updatedItems, updated: Date.now() } });
            }
          }
        }
        await database.collection('sales').deleteOne({ id });
      }
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Dealer Settlements API (Patiya) ──
  if (req.method === 'GET' && pathname === '/api/settlements') {
    try {
      const database = await connectDb();
      const settlements = await database.collection('settlements').find({}).sort({ date: -1, id: -1 }).toArray();
      return sendJson(res, settlements);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Pre-calculate sales for a dealer to build Patiya
  if (req.method === 'POST' && pathname === '/api/settlements/calculate') {
    try {
      const body = await readBody(req);
      const dealerId = Number(body.dealerId);
      const date = body.date || new Date().toISOString().split('T')[0];
      const consignmentId = body.consignmentId ? Number(body.consignmentId) : null;

      if (!dealerId) return sendJson(res, { error: 'dealerId is required' }, 400);

      const database = await connectDb();
      const dealer = await database.collection('contacts').findOne({ id: dealerId });
      if (!dealer) return sendJson(res, { error: 'Dealer not found' }, 404);

      // Find arrival crates, varieties, and consignments for this dealer
      const consignments = await database.collection('consignments').find({
        $or: [
          { dealerId },
          { dealerName: new RegExp(`^${dealer.name.trim()}$`, 'i') }
        ]
      }).toArray();

      // If specific consignment was targeted, verify it is not already settled
      let targetConsignments = [];
      if (consignmentId) {
        const found = consignments.find(c => c.id === consignmentId);
        if (!found) return sendJson(res, { error: 'Consignment lot not found' }, 404);
        if (found.status === 'Settled' || found.isSettled) {
          return sendJson(res, {
            error: `Consignment lot #${found.consignmentNo || found.id} has already been settled and finalized in Settlement #${found.settlementNo || found.settlementId || ''}! A single purchase cannot be settled more than once.`,
            alreadySettled: true,
            settlementId: found.settlementId
          }, 400);
        }
        targetConsignments = [found];
      } else {
        // Filter by date if provided
        const dateLots = consignments.filter(c => !date || c.date === date);
        if (dateLots.length > 0 && dateLots.every(c => c.status === 'Settled' || c.isSettled)) {
          return sendJson(res, {
            error: `All purchases / consignments for ${dealer.name} on ${date} have already been settled and finalized! Single purchases cannot be settled more than once.`,
            alreadySettled: true
          }, 400);
        }
        // Active unsettled consignments
        targetConsignments = dateLots.filter(c => c.status !== 'Settled' && !c.isSettled);
        if (targetConsignments.length === 0) {
          // If no active for this date, check any active unsettled for this dealer
          targetConsignments = consignments.filter(c => c.status !== 'Settled' && !c.isSettled);
        }
        if (targetConsignments.length === 0 && consignments.length > 0) {
          return sendJson(res, {
            error: `All purchases / consignments for ${dealer.name} have already been settled and finalized! Single purchases cannot be settled more than once.`,
            alreadySettled: true
          }, 400);
        }
      }

      const targetConsignmentIds = new Set(targetConsignments.map(c => c.id));

      // Find all sales bills that contained fish from this dealer
      const allSales = await database.collection('sales').find({}).toArray();
      const matchingLines = [];

      for (const s of allSales) {
        if (body.date && s.date !== body.date) continue;
        for (const line of s.lines) {
          const isDealerMatch = line.dealerId === dealerId || (line.dealerName && line.dealerName.toLowerCase() === dealer.name.toLowerCase());
          if (isDealerMatch) {
            // If line is linked to a specific consignment, only include if it's one of the target unsettled consignments
            if (line.consignmentId && targetConsignmentIds.size > 0 && !targetConsignmentIds.has(Number(line.consignmentId))) {
              continue;
            }
            const isKgLine = line.unit === 'KG' || line.unit === 'Kg' || Number(line.kgPerCrate) > 0;
            const lineCrates = Number(line.crates) > 0 ? Number(line.crates) : ((line.unit === 'Crate' || line.unit === 'Box') ? Number(line.qty) || 0 : 0);
            const lineKg = isKgLine
              ? (Number(line.qty) || (lineCrates * (Number(line.kgPerCrate) || 1)) || 0)
              : 0;
            const lineQty = isKgLine ? lineKg : lineCrates;
            const lineRate = Number(line.rate) || 0;
            const lineAmount = (line.amount !== undefined && line.amount !== null && !isNaN(line.amount) && Number(line.amount) > 0)
              ? Number(line.amount)
              : Math.round(lineQty * lineRate);

            matchingLines.push({
              saleId: s.id,
              billNo: s.billNo,
              date: s.date,
              consignmentId: line.consignmentId,
              variety: line.variety,
              unit: isKgLine ? 'KG' : 'Crate',
              crates: lineCrates,
              kg: lineKg,
              qty: lineQty,
              rate: lineRate,
              amount: lineAmount
            });
          }
        }
      }

      // Group by variety + rate so different rates (e.g. 70 @ 3000, 26 @ 2500) appear cleanly as sub-lots
      // If averagePricing is requested, group by variety + unit across all rates
      const varietyRateGroups = {};
      for (const l of matchingLines) {
        const v = l.variety || 'Fish';
        const r = Number(l.rate) || 0;
        const u = l.unit || 'Crate';
        const key = body.averagePricing ? `${v}___${u}` : `${v}___${r}___${u}`;
        if (!varietyRateGroups[key]) {
          varietyRateGroups[key] = {
            variety: v,
            unit: u,
            rate: r,
            consignmentId: l.consignmentId,
            cratesSold: 0,
            kgSold: 0,
            qtySold: 0,
            realizedRevenue: 0
          };
        }
        varietyRateGroups[key].cratesSold += Number(l.crates) || 0;
        varietyRateGroups[key].kgSold += Number(l.kg) || 0;
        varietyRateGroups[key].qtySold += Number(l.qty) || 0;
        varietyRateGroups[key].realizedRevenue += Number(l.amount) || 0;
      }

      const items = Object.values(varietyRateGroups).map((g, idx) => {
        const rev = Math.round(g.realizedRevenue);
        const effectiveRate = body.averagePricing
          ? (g.qtySold > 0 ? Math.round((rev / g.qtySold) * 100) / 100 : 0)
          : g.rate;
        const kgPerCrate = (g.cratesSold > 0 && g.kgSold > 0) ? Number((g.kgSold / g.cratesSold).toFixed(2)) : 0;
        return {
          id: idx + 1,
          consignmentId: g.consignmentId,
          variety: g.variety,
          unit: g.unit,
          crates: g.cratesSold,
          kgPerCrate,
          kgSold: g.kgSold,
          qtySold: g.qtySold,
          realizedRevenue: rev,
          systemAvgRate: effectiveRate,
          reportedRate: effectiveRate,
          reportedGross: rev,
          brokingProfit: 0
        };
      });

      const isKgCons = targetConsignments.some(c => c.isKg);
      const receivedVarietiesMap = {};
      let arrivalCratesToday = 0;
      let unsoldCrates = 0;

      for (const c of targetConsignments) {
        for (const it of (c.items || [])) {
          const varName = (it.variety || 'Fish').trim();
          const lineTotal = Number(it.crates) || 0;
          const lineUnsold = Number(it.unsoldCrates !== undefined ? it.unsoldCrates : it.crates) || 0;

          arrivalCratesToday += lineTotal;
          if (!receivedVarietiesMap[varName]) {
            receivedVarietiesMap[varName] = {
              variety: varName,
              unit: 'Crate',
              totalCrates: lineTotal,
              totalQty: lineTotal,
              unsoldCrates: lineUnsold,
              unsoldQty: lineUnsold
            };
          } else {
            receivedVarietiesMap[varName].totalCrates += lineTotal;
            receivedVarietiesMap[varName].totalQty += lineTotal;
            receivedVarietiesMap[varName].unsoldCrates += lineUnsold;
            receivedVarietiesMap[varName].unsoldQty += lineUnsold;
          }
          unsoldCrates += lineUnsold;
        }
      }

      const receivedVarieties = Object.values(receivedVarietiesMap);

      if (!arrivalCratesToday && items.length > 0) {
        arrivalCratesToday = items.reduce((s, it) => s + (Number(it.qtySold) || 0), 0);
      }

      let totalLorryBhada = 0;
      for (const c of targetConsignments) {
        totalLorryBhada += Number(c.lorryBhada) || 0;
      }

      // Financials / Previous Balance
      const fin = await getContactFinancials(dealerId);
      const previousBalance = fin.payableBalance || 0;

      return sendJson(res, {
        dealer,
        date,
        isKg: isKgCons,
        consignmentId: targetConsignments[0]?.id || null,
        consignmentIds: targetConsignments.map(c => c.id),
        items,
        receivedVarieties,
        defaultCommissionType: dealer.defaultCommissionType || 'percent',
        defaultCommissionVal: (dealer.defaultCommissionVal !== undefined && dealer.defaultCommissionVal !== null && dealer.defaultCommissionVal !== 0) ? dealer.defaultCommissionVal : '',
        arrivalCratesToday,
        unsoldCratesRemaining: unsoldCrates,
        lorryBhada: totalLorryBhada,
        previousBalance
      });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/settlements') {
    try {
      const body = await readBody(req);
      const settlement = normalizeSettlement(body);
      if (!settlement.dealerName) return sendJson(res, { error: 'Dealer name is required' }, 400);

      const database = await connectDb();

      // STRICT PREVENT DUPLICATE SETTLEMENT:
      let targetConsignmentIds = Array.isArray(settlement.consignmentIds) && settlement.consignmentIds.length > 0
        ? settlement.consignmentIds
        : (settlement.consignmentId ? [settlement.consignmentId] : []);

      const dealerConsignments = await database.collection('consignments').find({
        $or: [
          { dealerId: settlement.dealerId },
          { dealerName: new RegExp(`^${settlement.dealerName.trim()}$`, 'i') }
        ]
      }).toArray();

      if (targetConsignmentIds.length > 0) {
        // 1. Check if lot is already recorded as settled in settlements collection
        const existingSettlement = await database.collection('settlements').findOne({
          id: { $ne: settlement.id },
          $or: [
            { consignmentId: { $in: targetConsignmentIds } },
            { consignmentIds: { $in: targetConsignmentIds } }
          ]
        });
        if (existingSettlement) {
          return sendJson(res, {
            error: `This consignment lot has already been finalized in Settlement #${existingSettlement.settlementNo || existingSettlement.id}! Duplicate settlements for the same lot are not permitted.`
          }, 400);
        }

        for (const cid of targetConsignmentIds) {
          const c = dealerConsignments.find(item => item.id === cid);
          if (c && (c.status === 'Settled' || c.isSettled)) {
            return sendJson(res, {
              error: `Purchase lot #${c.consignmentNo || c.id} has already been settled and finalized in Settlement #${c.settlementNo || c.settlementId || ''}! Duplicate settlement is strictly prohibited.`
            }, 400);
          }
        }
      } else {
        const matchingForDate = dealerConsignments.filter(c => !settlement.date || c.date === settlement.date);
        if (matchingForDate.length > 0 && matchingForDate.every(c => c.status === 'Settled' || c.isSettled)) {
          return sendJson(res, {
            error: `All purchases/consignments for ${settlement.dealerName} on ${settlement.date} have already been settled and finalized! Duplicate settlement is strictly prohibited.`
          }, 400);
        }
        targetConsignmentIds = matchingForDate.filter(c => c.status !== 'Settled' && !c.isSettled).map(c => c.id);
        if (targetConsignmentIds.length === 0) {
          const anyActive = dealerConsignments.filter(c => c.status !== 'Settled' && !c.isSettled).map(c => c.id);
          targetConsignmentIds = anyActive;
        }
      }

      // Prevent rapid accidental double-clicking / duplicate submissions
      const recentDuplicate = await database.collection('settlements').findOne({
        id: { $ne: settlement.id },
        dealerId: settlement.dealerId,
        date: settlement.date,
        netPayableToDealer: settlement.netPayableToDealer,
        created: { $gt: Date.now() - 30000 }
      });
      if (recentDuplicate) {
        return sendJson(res, {
          error: `A matching settlement (#${recentDuplicate.settlementNo || recentDuplicate.id}) was just finalized moments ago! Duplicate settlement blocked.`
        }, 400);
      }

      settlement.consignmentIds = targetConsignmentIds;
      if (targetConsignmentIds.length > 0 && !settlement.consignmentId) {
        settlement.consignmentId = targetConsignmentIds[0];
      }

      await database.collection('settlements').replaceOne({ id: settlement.id }, settlement, { upsert: true });

      // Mark the settled consignments as Settled
      if (targetConsignmentIds.length > 0) {
        await database.collection('consignments').updateMany(
          { id: { $in: targetConsignmentIds } },
          {
            $set: {
              status: 'Settled',
              isSettled: true,
              settlementId: settlement.id,
              settlementNo: settlement.settlementNo,
              settledDate: settlement.date,
              settledAt: Date.now(),
              updated: Date.now()
            }
          }
        );
      }

      // Automatically deduct settled crates from active consignments for this dealer
      if (Array.isArray(settlement.items)) {
        for (const it of settlement.items) {
          let toDeduct = Number(it.crates) || (String(it.unit || '').toUpperCase() !== 'KG' ? (Number(it.qtySold) || 0) : 0);
          for (const c of dealerConsignments) {
            if (toDeduct <= 0) break;
            let modified = false;
            const updatedItems = (c.items || []).map(ci => {
              if (ci.variety && ci.variety.toLowerCase() === (it.variety || '').toLowerCase() && toDeduct > 0) {
                const currentUnsold = ci.unsoldCrates !== undefined ? Number(ci.unsoldCrates) : Number(ci.crates);
                const deduct = Math.min(toDeduct, currentUnsold);
                toDeduct -= deduct;
                modified = true;
                return { ...ci, unsoldCrates: Math.max(0, currentUnsold - deduct) };
              }
              return ci;
            });
            if (modified) {
              const allSold = updatedItems.every(ci => (ci.unsoldCrates || 0) === 0);
              const willBeSettled = allSold || targetConsignmentIds.includes(c.id);
              await database.collection('consignments').updateOne(
                { id: c.id },
                {
                  $set: {
                    items: updatedItems,
                    status: willBeSettled ? 'Settled' : c.status,
                    isSettled: targetConsignmentIds.includes(c.id) ? true : c.isSettled,
                    updated: Date.now()
                  }
                }
              );
            }
          }
        }
      }

      // Automatically sync on-the-spot driver cash payment to Payments collection
      if (settlement.cashPaidToday > 0) {
        const paymentId = Number(`88${settlement.id}`.slice(0, 14)) || Date.now();
        await database.collection('payments').replaceOne(
          { linkedSettlementId: settlement.id },
          {
            id: paymentId,
            paymentNo: `PAY-SET-${settlement.settlementNo || settlement.id}`,
            date: settlement.date,
            contactId: settlement.dealerId,
            contactName: settlement.dealerName,
            type: 'DEALER_PAYMENT',
            amount: settlement.cashPaidToday,
            settlementDiscount: 0,
            paymentMode: 'Cash',
            referenceNo: settlement.cashPaidPayee || 'Cash to Driver on Settlement',
            linkedSettlementId: settlement.id,
            notes: `Settlement #${settlement.settlementNo} on-the-spot payout: ${settlement.cashPaidPayee || 'Cash to Driver'}`,
            created: settlement.created || Date.now(),
            updated: Date.now()
          },
          { upsert: true }
        );
      } else {
        await database.collection('payments').deleteMany({ linkedSettlementId: settlement.id });
      }

      return sendJson(res, settlement);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Bulk Delete Settlements (Patiya)
  if (req.method === 'POST' && pathname === '/api/settlements/bulk-delete') {
    try {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(n => !isNaN(n)) : [];
      if (ids.length === 0) return sendJson(res, { error: 'No IDs provided' }, 400);

      const database = await connectDb();
      let deletedCount = 0;
      for (const id of ids) {
        const settlement = await database.collection('settlements').findOne({ id });
        await database.collection('settlements').deleteOne({ id });
        await database.collection('payments').deleteMany({ linkedSettlementId: id });

        const targetConsignmentIds = settlement && Array.isArray(settlement.consignmentIds) ? settlement.consignmentIds : [];
        const query = {
          $or: [
            { settlementId: id },
            ...(targetConsignmentIds.length > 0 ? [{ id: { $in: targetConsignmentIds } }] : [])
          ]
        };
        const matchedConsignments = await database.collection('consignments').find(query).toArray();
        for (const c of matchedConsignments) {
          const restoredItems = (c.items || []).map(ci => ({
            ...ci,
            unsoldCrates: ci.crates !== undefined ? ci.crates : (ci.unsoldCrates || 0)
          }));
          await database.collection('consignments').updateOne(
            { id: c.id },
            {
              $set: {
                status: 'Active',
                isSettled: false,
                settlementId: null,
                settlementNo: null,
                settledDate: null,
                settledAt: null,
                items: restoredItems,
                updated: Date.now()
              }
            }
          );
        }
        deletedCount++;
      }
      return sendJson(res, { ok: true, count: deletedCount });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname === '/api/settlements') {
    try {
      const database = await connectDb();
      await database.collection('settlements').deleteMany({});
      const allCons = await database.collection('consignments').find({}).toArray();
      for (const c of allCons) {
        const restoredItems = (c.items || []).map(ci => ({
          ...ci,
          unsoldCrates: ci.crates !== undefined ? ci.crates : (ci.unsoldCrates || 0)
        }));
        await database.collection('consignments').updateOne(
          { id: c.id },
          {
            $set: {
              status: 'Active',
              isSettled: false,
              settlementId: null,
              settlementNo: null,
              settledDate: null,
              settledAt: null,
              items: restoredItems,
              updated: Date.now()
            }
          }
        );
      }
      if (useLocalStorage) {
        writeJsonFile('settlements.json', []);
      }
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/settlements/')) {
    try {
      const id = Number(pathname.split('/').pop());
      const database = await connectDb();
      const settlement = await database.collection('settlements').findOne({ id });
      await database.collection('settlements').deleteOne({ id });
      await database.collection('payments').deleteMany({ linkedSettlementId: id });

      const targetConsignmentIds = settlement && Array.isArray(settlement.consignmentIds) ? settlement.consignmentIds : [];
      const query = {
        $or: [
          { settlementId: id },
          ...(targetConsignmentIds.length > 0 ? [{ id: { $in: targetConsignmentIds } }] : [])
        ]
      };
      const matchedConsignments = await database.collection('consignments').find(query).toArray();
      for (const c of matchedConsignments) {
        const restoredItems = (c.items || []).map(ci => ({
          ...ci,
          unsoldCrates: ci.crates !== undefined ? ci.crates : (ci.unsoldCrates || 0)
        }));
        await database.collection('consignments').updateOne(
          { id: c.id },
          {
            $set: {
              status: 'Active',
              isSettled: false,
              settlementId: null,
              settlementNo: null,
              settledDate: null,
              settledAt: null,
              items: restoredItems,
              updated: Date.now()
            }
          }
        );
      }
      if (useLocalStorage) {
        let settlements = readJsonFile('settlements.json', []);
        settlements = settlements.filter(s => Number(s.id) !== id);
        writeJsonFile('settlements.json', settlements);
      }
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Payments & Settlements API ──
  if (req.method === 'GET' && pathname === '/api/payments') {
    try {
      const database = await connectDb();
      const payments = await database.collection('payments').find({}).sort({ date: -1, id: -1 }).toArray();
      return sendJson(res, payments);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/payments') {
    try {
      const body = await readBody(req);
      const p = normalizePayment(body);
      if (!p.contactName) return sendJson(res, { error: 'Contact name is required' }, 400);
      if (p.amount <= 0 && p.settlementDiscount <= 0) {
        return sendJson(res, { error: 'Payment amount or discount must be greater than 0' }, 400);
      }

      const database = await connectDb();
      let contact = await database.collection('contacts').findOne({ name: p.contactName });
      if (!contact && p.contactId) {
        contact = await database.collection('contacts').findOne({ id: p.contactId });
      }
      if (contact) p.contactId = contact.id;

      await database.collection('payments').replaceOne({ id: p.id }, p, { upsert: true });
      return sendJson(res, p);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Bulk Delete Payments
  if (req.method === 'POST' && pathname === '/api/payments/bulk-delete') {
    try {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(n => !isNaN(n)) : [];
      if (ids.length === 0) return sendJson(res, { error: 'No IDs provided' }, 400);

      const database = await connectDb();
      let deletedCount = 0;
      for (const id of ids) {
        await database.collection('payments').deleteOne({ id });
        deletedCount++;
      }
      return sendJson(res, { ok: true, count: deletedCount });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/payments/')) {
    try {
      const id = Number(pathname.split('/').pop());
      const database = await connectDb();
      await database.collection('payments').deleteOne({ id });
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Inventory API ──
  if (req.method === 'GET' && pathname === '/api/inventory') {
    try {
      const todayParam = searchParams.get('today') || '';
      const stock = await getLiveStockSummary(todayParam);
      return sendJson(res, stock);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname === '/api/inventory') {
    try {
      const variety = searchParams.get('variety');
      if (!variety) return sendJson(res, { error: 'Variety parameter is required' }, 400);

      const database = await connectDb();
      const consignments = await database.collection('consignments').find({}).toArray();
      let updatedCount = 0;

      for (const c of consignments) {
        let changed = false;
        if (c.items && Array.isArray(c.items)) {
          for (const it of c.items) {
            const v = (it.variety || '').trim().toLowerCase();
            const target = variety.trim().toLowerCase();
            if (v === target || v.startsWith(target) || target.startsWith(v)) {
              it.unsoldCrates = 0;
              it.unsoldWeightKg = 0;
              changed = true;
            }
          }
        }
        if (changed) {
          await database.collection('consignments').replaceOne({ id: c.id }, c);
          updatedCount++;
        }
      }

      return sendJson(res, { ok: true, variety, updatedConsignments: updatedCount });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Daybook API ──
  if (req.method === 'GET' && pathname === '/api/daybook') {
    try {
      const date = searchParams.get('date') || new Date().toISOString().split('T')[0];
      const daybookData = await getDaybook(date);
      return sendJson(res, daybookData);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/daybook') {
    try {
      const body = await readBody(req);
      const database = await connectDb();
      const entry = {
        id: Number(body.id) || Date.now(),
        date: body.date || new Date().toISOString().split('T')[0],
        time: body.time || new Date().toLocaleTimeString('en-US', { hour12: false }),
        type: body.type || 'MANUAL_ENTRY',
        category: body.category || 'Expense',
        description: String(body.description || '').trim(),
        mode: body.mode || 'Cash',
        inflow: Number(body.inflow) || 0,
        outflow: Number(body.outflow) || 0,
        created: Date.now()
      };
      await database.collection('daybook').insertOne(entry);
      return sendJson(res, entry);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Bank Accounts API ──
  if (req.method === 'GET' && pathname === '/api/bank-accounts') {
    try {
      const overview = await getTreasuryOverview();
      return sendJson(res, overview);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/bank-accounts') {
    try {
      const body = await readBody(req);
      const database = await connectDb();
      let accounts = useLocalStorage ? readJsonFile('bank_accounts.json', null) : await database.collection('bank_accounts').find({}).toArray();
      if (!accounts || !Array.isArray(accounts)) accounts = getDefaultBankAccounts();

      const id = Number(body.id) || Date.now();
      const existingIdx = accounts.findIndex(a => Number(a.id) === id);

      const accObj = {
        id,
        accountName: String(body.accountName || '').trim() || 'Bank Account',
        bankName: String(body.bankName || '').trim() || 'Bank',
        accountNumber: String(body.accountNumber || '').trim(),
        ifscCode: String(body.ifscCode || '').trim().toUpperCase(),
        accountType: body.accountType || 'Current',
        upiId: String(body.upiId || '').trim(),
        branch: String(body.branch || '').trim(),
        openingBalance: Number(body.openingBalance) || 0,
        isActive: body.isActive !== false,
        created: existingIdx >= 0 ? accounts[existingIdx].created : Date.now(),
        updated: Date.now()
      };

      if (existingIdx >= 0) {
        accounts[existingIdx] = accObj;
      } else {
        accounts.push(accObj);
      }

      if (useLocalStorage) {
        writeJsonFile('bank_accounts.json', accounts);
      } else {
        await database.collection('bank_accounts').replaceOne({ id }, accObj, { upsert: true });
      }

      return sendJson(res, accObj);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/bank-accounts/')) {
    try {
      const rawId = pathname.split('/').pop();
      const numId = Number(rawId);
      const database = await connectDb();
      await database.collection('bank_accounts').deleteOne({
        $or: [{ id: numId }, { id: rawId }]
      });
      let accounts = readJsonFile('bank_accounts.json', []);
      accounts = accounts.filter(a => Number(a.id) !== numId && String(a.id) !== rawId);
      writeJsonFile('bank_accounts.json', accounts);
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Edit Cash in Hand (Physical Drawer) Balance ──
  if (req.method === 'POST' && pathname === '/api/treasury/cash-in-hand') {
    try {
      const body = await readBody(req);
      const targetBalance = Number(body.amount) || 0;
      const database = await connectDb();

      const overview = await getTreasuryOverview();
      const netTxns = (overview.cashInHand.totalIn || 0) - (overview.cashInHand.totalOut || 0);
      const newOpening = targetBalance - netTxns;

      const currentSettings = (useLocalStorage ? readJsonFile('settings.json', null) : await database.collection('settings').findOne({ _id: 'app_settings' })) || getDefaultSettings();
      const updated = {
        ...(Array.isArray(currentSettings) ? getDefaultSettings() : currentSettings),
        openingCashInHand: newOpening,
        updatedAt: new Date().toISOString()
      };

      if (useLocalStorage) {
        writeJsonFile('settings.json', updated);
      } else {
        await database.collection('settings').replaceOne({ _id: 'app_settings' }, { _id: 'app_settings', ...updated }, { upsert: true });
        writeJsonFile('settings.json', updated);
      }

      return sendJson(res, { ok: true, currentBalance: targetBalance, openingCashInHand: newOpening });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Treasury Transactions API (Cash In/Out, Bank In/Out, Contra) ──
  if (req.method === 'GET' && pathname === '/api/treasury/transactions') {
    try {
      const txns = await getTreasuryTransactions();
      return sendJson(res, txns);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/treasury/transactions') {
    try {
      const body = await readBody(req);
      const database = await connectDb();
      const id = Number(body.id) || Date.now();
      const txObj = {
        id,
        date: body.date || new Date().toISOString().split('T')[0],
        time: body.time || new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        type: body.type || 'CASH_IN',
        accountId: body.accountId || 'cash_in_hand',
        toAccountId: body.toAccountId || null,
        amount: Number(body.amount) || 0,
        category: String(body.category || 'General').trim(),
        referenceNo: String(body.referenceNo || '').trim(),
        contactId: Number(body.contactId) || null,
        contactName: String(body.contactName || '').trim(),
        notes: String(body.notes || '').trim(),
        created: Date.now()
      };

      if (txObj.amount <= 0) {
        return sendJson(res, { error: 'Amount must be greater than 0' }, 400);
      }

      if (useLocalStorage) {
        const list = readJsonFile('treasury_transactions.json', []);
        list.push(txObj);
        writeJsonFile('treasury_transactions.json', list);
      } else {
        await database.collection('treasury_transactions').insertOne(txObj);
      }

      return sendJson(res, txObj);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // Bulk Delete Treasury Transactions
  if (req.method === 'POST' && pathname === '/api/treasury/transactions/bulk-delete') {
    try {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids : [];
      if (ids.length === 0) return sendJson(res, { error: 'No IDs provided' }, 400);

      const database = await connectDb();
      let deletedCount = 0;
      let treasuryList = useLocalStorage ? readJsonFile('treasury_transactions.json', []) : null;

      for (const item of ids) {
        const strId = String(item);
        if (strId.startsWith('PAY-')) {
          const payId = Number(strId.replace('PAY-', ''));
          await database.collection('payments').deleteOne({ id: payId });
          deletedCount++;
        } else {
          const numId = Number(strId.replace('TRX-', ''));
          if (!isNaN(numId)) {
            if (useLocalStorage && treasuryList) {
              treasuryList = treasuryList.filter(t => Number(t.id) !== numId);
            } else {
              await database.collection('treasury_transactions').deleteOne({ id: numId });
            }
            deletedCount++;
          }
        }
      }

      if (useLocalStorage && treasuryList) {
        writeJsonFile('treasury_transactions.json', treasuryList);
      }

      return sendJson(res, { ok: true, count: deletedCount });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/treasury/transactions/')) {
    try {
      const rawId = pathname.split('/').pop().replace('TRX-', '');
      const id = Number(rawId);
      const database = await connectDb();
      if (useLocalStorage) {
        let list = readJsonFile('treasury_transactions.json', []);
        list = list.filter(t => Number(t.id) !== id);
        writeJsonFile('treasury_transactions.json', list);
      } else {
        await database.collection('treasury_transactions').deleteOne({ id });
      }
      return sendJson(res, { ok: true });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Products / Fish Varieties API ──
  if (req.method === 'GET' && pathname === '/api/products') {
    try {
      const database = await connectDb();
      const products = await database.collection('products').find({}).sort({ name: 1 }).toArray();
      return sendJson(res, products);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/products') {
    try {
      const body = await readBody(req);
      const database = await connectDb();
      const prod = {
        id: Number(body.id) || Date.now(),
        name: String(body.name || '').trim(),
        defaultUnit: body.defaultUnit === 'Kg' ? 'Kg' : 'Crate',
        created: Date.now()
      };
      await database.collection('products').replaceOne({ id: prod.id }, prod, { upsert: true });
      return sendJson(res, prod);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Reports & Dashboard Stats API ──
  if (req.method === 'GET' && pathname === '/api/reports') {
    try {
      const database = await connectDb();
      const settlements = await database.collection('settlements').find({}).toArray();
      const sales = await database.collection('sales').find({}).toArray();
      const contacts = await database.collection('contacts').find({}).toArray();
      const consignments = await database.collection('consignments').find({}).toArray();

      let totalGrossConsignmentSales = 0;
      let totalBrokerCommission = 0;
      let totalBrokingProfit = 0;
      let totalBadDebtLoss = 0;

      for (const s of settlements) {
        totalGrossConsignmentSales += Number(s.totalReportedGross) || 0;
        totalBrokerCommission += Number(s.commissionAmount) || 0;
        totalBrokingProfit += Number(s.totalBrokingProfit) || 0;
      }

      for (const s of sales) {
        if (s.isBadDebt) {
          totalBadDebtLoss += Number(s.total) || 0;
        }
      }

      const totalBrokerEarnings = totalBrokerCommission + totalBrokingProfit;
      const netCompanyProfit = totalBrokerEarnings - totalBadDebtLoss;

      // Crates counts
      let totalCratesReceived = 0;
      let totalCratesUnsold = 0;
      for (const c of consignments) {
        for (const it of c.items) {
          totalCratesReceived += Number(it.crates) || 0;
          totalCratesUnsold += Number(it.unsoldCrates) || 0;
        }
      }

      // Overdue stats
      let overdueBuyersCount = 0;
      let totalOverdueAmount = 0;
      const overdueList = [];

      for (const c of contacts) {
        if (c.isBuyer) {
          const fin = await getContactFinancials(c.id);
          if (fin.isOverdue && fin.receivableBalance > 0) {
            overdueBuyersCount++;
            totalOverdueAmount += fin.receivableBalance;
            overdueList.push({
              id: c.id,
              name: c.name,
              phone: c.phone,
              receivableBalance: fin.receivableBalance,
              daysOverdue: fin.daysOverdue
            });
          }
        }
      }

      // Cash today
      const todayDate = new Date().toISOString().split('T')[0];
      const todayDaybook = await getDaybook(todayDate);

      return sendJson(res, {
        totalGrossConsignmentSales,
        totalBrokerCommission,
        totalBrokingProfit,
        totalBrokerEarnings,
        totalBadDebtLoss,
        netCompanyProfit,
        totalCratesReceived,
        totalCratesUnsold,
        overdueBuyersCount,
        totalOverdueAmount,
        overdueList,
        todayCashIn: todayDaybook.summary.cashIn,
        todayCashOut: todayDaybook.summary.cashOut,
        netCashToday: todayDaybook.summary.netCashChange
      });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Settings API ──
  if (req.method === 'GET' && pathname === '/api/settings') {
    try {
      const database = await connectDb();
      let settings = null;
      if (useLocalStorage) {
        settings = readJsonFile('settings.json', null);
      } else {
        settings = await database.collection('settings').findOne({ _id: 'app_settings' });
      }
      if (!settings || Array.isArray(settings)) {
        settings = getDefaultSettings();
      } else {
        settings = { ...getDefaultSettings(), ...settings };
      }
      return sendJson(res, settings);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  if (req.method === 'POST' && pathname === '/api/settings') {
    try {
      const body = await readBody(req);
      const database = await connectDb();
      const current = (useLocalStorage ? readJsonFile('settings.json', null) : await database.collection('settings').findOne({ _id: 'app_settings' })) || getDefaultSettings();
      const updated = {
        ...(Array.isArray(current) ? getDefaultSettings() : current),
        ...body,
        updatedAt: new Date().toISOString()
      };
      if (useLocalStorage) {
        writeJsonFile('settings.json', updated);
      } else {
        await database.collection('settings').replaceOne({ _id: 'app_settings' }, { _id: 'app_settings', ...updated }, { upsert: true });
      }
      return sendJson(res, updated);
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Reset / Clear All Business Data ──
  if (req.method === 'POST' && pathname === '/api/system/reset-data') {
    try {
      const body = await readBody(req);
      const pin = String(body.pin || '').trim();
      const settings = (useLocalStorage ? readJsonFile('settings.json', null) : await (await connectDb()).collection('settings').findOne({ _id: 'app_settings' })) || getDefaultSettings();
      const validPin = String(settings.settingsPin || '8181').trim();
      if (pin !== validPin) {
        return sendJson(res, { error: 'Invalid Security PIN' }, 403);
      }

      const database = await connectDb();
      await database.collection('consignments').deleteMany({});
      await database.collection('sales').deleteMany({});
      await database.collection('settlements').deleteMany({});
      await database.collection('payments').deleteMany({});
      await database.collection('daybook').deleteMany({});
      await database.collection('treasury_transactions').deleteMany({});
      await database.collection('contacts').deleteMany({});

      writeJsonFile('consignments.json', []);
      writeJsonFile('sales.json', []);
      writeJsonFile('settlements.json', []);
      writeJsonFile('payments.json', []);
      writeJsonFile('daybook.json', []);
      writeJsonFile('treasury_transactions.json', []);
      writeJsonFile('contacts.json', []);

      return sendJson(res, { ok: true, message: 'All business records wiped successfully' });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Backup Export API ──
  if (req.method === 'GET' && pathname === '/api/backup/export') {
    try {
      const database = await connectDb();
      const consignments = await database.collection('consignments').find({}).toArray();
      const contacts = await database.collection('contacts').find({}).toArray();
      const sales = await database.collection('sales').find({}).toArray();
      const settlements = await database.collection('settlements').find({}).toArray();
      const payments = await database.collection('payments').find({}).toArray();
      const daybook = await database.collection('daybook').find({}).toArray();
      const products = await database.collection('products').find({}).toArray();
      const bank_accounts = useLocalStorage ? readJsonFile('bank_accounts.json', getDefaultBankAccounts()) : await database.collection('bank_accounts').find({}).toArray();
      const treasury_transactions = useLocalStorage ? readJsonFile('treasury_transactions.json', []) : await database.collection('treasury_transactions').find({}).toArray();
      const settings = useLocalStorage ? readJsonFile('settings.json', getDefaultSettings()) : (await database.collection('settings').findOne({ _id: 'app_settings' }) || getDefaultSettings());
      return sendJson(res, {
        app: 'Billify',
        version: '1.0.0',
        exportedAt: new Date().toISOString(),
        data: {
          consignments,
          contacts,
          sales,
          settlements,
          payments,
          daybook,
          products,
          bank_accounts,
          treasury_transactions,
          settings
        }
      });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Backup Restore API ──
  if (req.method === 'POST' && pathname === '/api/backup/restore') {
    try {
      const body = await readBody(req);
      const payload = body && body.data ? body.data : body;
      if (!payload || typeof payload !== 'object') {
        return sendJson(res, { error: 'Invalid backup payload format' }, 400);
      }

      const database = await connectDb();
      const collections = [
        'consignments',
        'contacts',
        'sales',
        'settlements',
        'payments',
        'daybook',
        'products',
        'bank_accounts',
        'treasury_transactions'
      ];

      for (const col of collections) {
        if (Array.isArray(payload[col])) {
          await database.collection(col).deleteMany({});
          if (payload[col].length > 0) {
            await database.collection(col).insertMany(payload[col]);
          }
          writeJsonFile(`${col}.json`, payload[col]);
        }
      }

      if (payload.settings && typeof payload.settings === 'object') {
        const cleanSettings = { ...payload.settings };
        delete cleanSettings._id;
        if (!useLocalStorage) {
          await database.collection('settings').replaceOne(
            { _id: 'app_settings' },
            { _id: 'app_settings', ...cleanSettings },
            { upsert: true }
          );
        }
        writeJsonFile('settings.json', cleanSettings);
      }

      return sendJson(res, { ok: true, message: 'Backup data successfully restored and synchronized' });
    } catch (err) {
      return sendJson(res, { error: err.message }, 500);
    }
  }

  // ── Static Files Fallback ──
  if (req.method === 'GET') {
    return serveStatic(req, res, pathname);
  }

  res.writeHead(405);
  res.end('Method Not Allowed');
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Fish Brokerage ERP Server running at http://localhost:${PORT}`);
  });

  const handleShutdown = async (signal) => {
    console.log(`\nReceived ${signal}, gracefully shutting down Billify ERP server...`);
    server.close(async () => {
      console.log('HTTP server closed.');
      if (client) {
        try {
          await client.close();
          console.log('MongoDB connection closed.');
        } catch (err) {
          console.error('Error closing MongoDB connection:', err.message);
        }
      }
      process.exit(0);
    });

    setTimeout(() => {
      console.error('Forced shutdown due to timeout.');
      process.exit(1);
    }, 5000).unref();
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
}

module.exports = { server, connectDb };
