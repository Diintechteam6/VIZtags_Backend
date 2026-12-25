const crypto = require('crypto');
const Category = require('../models/Category');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const InventoryTransaction = require('../models/InventoryTransaction');

const BUSINESS_TEMPLATES = {
  electronics: {
    categories: ['Smartphones & Accessories', 'Audio & Wearables'],
    products: [
      { name: 'Wireless Bluetooth Earbuds', sku: 'ELC-001', catIdx: 1, cost: 1300, price: 1999, qty: 4, rack: 'Rack E-1' },
      { name: 'Fast 65W GaN Charger', sku: 'ELC-002', catIdx: 0, cost: 950, price: 1499, qty: 3, rack: 'Rack E-2' },
      { name: 'Smart Fitness Watch', sku: 'ELC-003', catIdx: 1, cost: 2200, price: 3299, qty: 3, rack: 'Rack E-3' },
    ],
  },
  footwear: {
    categories: ["Men's Footwear", "Women's Footwear"],
    products: [
      { name: 'Running Sports Shoes', sku: 'FTW-001', catIdx: 0, cost: 1650, price: 2499, qty: 4, rack: 'Rack F-1' },
      { name: 'Classic Leather Loafers', sku: 'FTW-002', catIdx: 0, cost: 1200, price: 1899, qty: 3, rack: 'Rack F-2' },
      { name: 'Ethnic Embroidered Mojari', sku: 'FTW-003', catIdx: 1, cost: 800, price: 1299, qty: 3, rack: 'Rack F-3' },
    ],
  },
  books: {
    categories: ['Books & Novels', 'Office Stationery'],
    products: [
      { name: 'Hardcover Business Strategy Book', sku: 'BKS-001', catIdx: 0, cost: 350, price: 599, qty: 4, rack: 'Shelf B-1' },
      { name: 'Premium Leather Journal A5', sku: 'BKS-002', catIdx: 1, cost: 250, price: 449, qty: 4, rack: 'Shelf B-2' },
      { name: 'Fountain Pen Gift Set', sku: 'BKS-003', catIdx: 1, cost: 480, price: 799, qty: 2, rack: 'Shelf B-3' },
    ],
  },
  clothing: {
    categories: ['Sarees & Ethnic', 'Casual Wear'],
    products: [
      { name: 'Banarasi Silk Saree', sku: 'CLT-001', catIdx: 0, cost: 3100, price: 4500, qty: 3, rack: 'Rack C-1' },
      { name: 'Cotton Kurta Set', sku: 'CLT-002', catIdx: 1, cost: 1150, price: 1799, qty: 4, rack: 'Rack C-2' },
      { name: 'Embroidered Dupatta', sku: 'CLT-003', catIdx: 0, cost: 550, price: 899, qty: 3, rack: 'Rack C-3' },
    ],
  },
  jewellery: {
    categories: ['Gold & Bridal', 'Silver & Fashion'],
    products: [
      { name: 'Kundan Necklace Set', sku: 'JWL-001', catIdx: 0, cost: 6200, price: 8500, qty: 2, rack: 'Vault J-1' },
      { name: 'Silver Anklet Pair', sku: 'JWL-002', catIdx: 1, cost: 1500, price: 2200, qty: 3, rack: 'Vault J-2' },
      { name: 'Stone Studded Bangles', sku: 'JWL-003', catIdx: 0, cost: 2300, price: 3400, qty: 3, rack: 'Vault J-3' },
    ],
  },
  cosmetics: {
    categories: ['Skincare', 'Makeup'],
    products: [
      { name: 'Vitamin C Glow Serum', sku: 'COS-001', catIdx: 0, cost: 420, price: 699, qty: 4, rack: 'Shelf M-1' },
      { name: 'Matte Lipstick Collection', sku: 'COS-002', catIdx: 1, cost: 310, price: 549, qty: 4, rack: 'Shelf M-2' },
      { name: 'Herbal Face Wash', sku: 'COS-003', catIdx: 0, cost: 190, price: 349, qty: 3, rack: 'Shelf M-3' },
    ],
  },
  pharmacy: {
    categories: ['Wellness & Devices', 'Daily Care'],
    products: [
      { name: 'Digital BP Monitor', sku: 'PHM-001', catIdx: 0, cost: 1250, price: 1850, qty: 3, rack: 'Rack P-1' },
      { name: 'Infrared Thermometer', sku: 'PHM-002', catIdx: 0, cost: 750, price: 1199, qty: 3, rack: 'Rack P-2' },
      { name: 'First Aid Care Kit', sku: 'PHM-003', catIdx: 1, cost: 280, price: 499, qty: 4, rack: 'Rack P-3' },
    ],
  },
  default: {
    categories: ['Featured Items', 'Daily Essentials'],
    products: [
      { name: 'Store Signature Pack', sku: 'GEN-001', catIdx: 0, cost: 650, price: 999, qty: 4, rack: 'Rack A-1' },
      { name: 'Premium Retail Box', sku: 'GEN-002', catIdx: 0, cost: 980, price: 1499, qty: 3, rack: 'Rack A-2' },
      { name: 'Everyday Value Bundle', sku: 'GEN-003', catIdx: 1, cost: 300, price: 499, qty: 3, rack: 'Rack A-3' },
    ],
  },
};

function resolveTemplate(businessType = '') {
  const t = businessType.toLowerCase();
  if (t.includes('electronic')) return BUSINESS_TEMPLATES.electronics;
  if (t.includes('footwear')) return BUSINESS_TEMPLATES.footwear;
  if (t.includes('book') || t.includes('stationery')) return BUSINESS_TEMPLATES.books;
  if (t.includes('cloth') || t.includes('garment') || t.includes('saree')) return BUSINESS_TEMPLATES.clothing;
  if (t.includes('jewel')) return BUSINESS_TEMPLATES.jewellery;
  if (t.includes('cosmetic') || t.includes('beauty')) return BUSINESS_TEMPLATES.cosmetics;
  if (t.includes('pharma') || t.includes('health') || t.includes('medic')) return BUSINESS_TEMPLATES.pharmacy;
  return BUSINESS_TEMPLATES.default;
}

function generateUniqueEpc() {
  return `E280${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
}

async function seedDemoDataForClient({ clientId, businessType, userId }) {
  try {
    const template = resolveTemplate(businessType);
    const createdCats = [];

    for (const catName of template.categories) {
      const cat = await Category.create({
        clientId,
        categoryName: catName,
        description: `Demo ${catName} category`,
        status: 'active',
      });
      createdCats.push(cat);
    }

    for (const item of template.products) {
      const category = createdCats[item.catIdx] || createdCats[0];
      const product = await Product.create({
        clientId,
        productName: item.name,
        SKU: item.sku,
        productCode: item.sku,
        categoryId: category ? category._id : null,
        description: `Demo ${businessType || 'Retail'} item`,
        costPrice: item.cost,
        sellingPrice: item.price,
        totalQuantity: item.qty,
        lowStockThreshold: 2,
        rackLocation: item.rack,
        status: 'active',
      });

      const epcs = [];
      for (let i = 0; i < item.qty; i++) {
        const epc = generateUniqueEpc();
        epcs.push(epc);
        await RfidTag.create({
          clientId,
          productId: product._id,
          EPC: epc,
          tagType: 'Passive UHF',
          status: 'active',
          assignedAt: new Date(),
          history: [
            {
              action: 'assigned',
              productId: product._id,
              performedBy: userId,
              notes: 'Demo tag auto-generated on client registration',
            },
          ],
        });
      }

      await InventoryTransaction.create({
        clientId,
        productId: product._id,
        transactionType: 'stock_in',
        quantity: item.qty,
        previousQuantity: 0,
        newQuantity: item.qty,
        reference: 'DEMO-INIT',
        epcs,
        performedBy: userId,
        remarks: `Initial demo stock for ${businessType || 'Store'}`,
      });
    }
  } catch (err) {
    // Non-fatal: client creation should still succeed even if demo seed encounters an issue
    console.error('Demo client seed warning:', err.message);
  }
}

module.exports = { seedDemoDataForClient };
