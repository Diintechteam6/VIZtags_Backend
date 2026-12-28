const crypto = require('crypto');
const Category = require('../models/Category');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const InventoryTransaction = require('../models/InventoryTransaction');
const Invoice = require('../models/Invoice');
const Notification = require('../models/Notification');

const BUSINESS_TEMPLATES = {
  electronics: {
    categories: [
      { name: 'Smartphones & Accessories', subs: ['Chargers & Cables', 'Cases & Covers'] },
      { name: 'Audio & Wearables', subs: ['Bluetooth Earbuds', 'Smartwatches'] },
    ],
    products: [
      { name: 'Wireless Bluetooth Earbuds', sku: 'ELC-001', catIdx: 1, subIdx: 0, cost: 1300, price: 1999, qty: 4, floor: 'Ground Floor', rack: 'Rack E-1' },
      { name: 'Fast 65W GaN Charger', sku: 'ELC-002', catIdx: 0, subIdx: 0, cost: 950, price: 1499, qty: 3, floor: 'Ground Floor', rack: 'Rack E-2' },
      { name: 'Smart Fitness Watch', sku: 'ELC-003', catIdx: 1, subIdx: 1, cost: 2200, price: 3299, qty: 3, floor: '1st Floor', rack: 'Rack E-3' },
    ],
  },
  footwear: {
    categories: [
      { name: "Men's Footwear", subs: ['Sports Shoes', 'Formal Loafers'] },
      { name: "Women's Footwear", subs: ['Ethnic Mojari', 'Sandals'] },
    ],
    products: [
      { name: 'Running Sports Shoes', sku: 'FTW-001', catIdx: 0, subIdx: 0, cost: 1650, price: 2499, qty: 4, floor: 'Ground Floor', rack: 'Rack F-1' },
      { name: 'Classic Leather Loafers', sku: 'FTW-002', catIdx: 0, subIdx: 1, cost: 1200, price: 1899, qty: 3, floor: 'Ground Floor', rack: 'Rack F-2' },
      { name: 'Ethnic Embroidered Mojari', sku: 'FTW-003', catIdx: 1, subIdx: 0, cost: 800, price: 1299, qty: 3, floor: '1st Floor', rack: 'Rack F-3' },
    ],
  },
  books: {
    categories: [
      { name: 'Books & Novels', subs: ['Business & Self-Help', 'Fiction'] },
      { name: 'Office Stationery', subs: ['Notebooks & Journals', 'Pens & Gift Sets'] },
    ],
    products: [
      { name: 'Hardcover Business Strategy Book', sku: 'BKS-001', catIdx: 0, subIdx: 0, cost: 350, price: 599, qty: 4, floor: 'Ground Floor', rack: 'Shelf B-1' },
      { name: 'Premium Leather Journal A5', sku: 'BKS-002', catIdx: 1, subIdx: 0, cost: 250, price: 449, qty: 4, floor: 'Ground Floor', rack: 'Shelf B-2' },
      { name: 'Fountain Pen Gift Set', sku: 'BKS-003', catIdx: 1, subIdx: 1, cost: 480, price: 799, qty: 2, floor: '1st Floor', rack: 'Shelf B-3' },
    ],
  },
  clothing: {
    categories: [
      { name: 'Sarees & Ethnic', subs: ['Banarasi Saree', 'Dupatta & Stoles'] },
      { name: 'Casual Wear', subs: ['Cotton Kurtas', 'Denim & Shirts'] },
    ],
    products: [
      { name: 'Banarasi Silk Saree', sku: 'CLT-001', catIdx: 0, subIdx: 0, cost: 3100, price: 4500, qty: 3, floor: '1st Floor', rack: 'Rack C-1' },
      { name: 'Cotton Kurta Set', sku: 'CLT-002', catIdx: 1, subIdx: 0, cost: 1150, price: 1799, qty: 4, floor: 'Ground Floor', rack: 'Rack C-2' },
      { name: 'Embroidered Dupatta', sku: 'CLT-003', catIdx: 0, subIdx: 1, cost: 550, price: 899, qty: 3, floor: '1st Floor', rack: 'Rack C-3' },
    ],
  },
  jewellery: {
    categories: [
      { name: 'Gold & Bridal', subs: ['Necklace Sets', 'Bridal Bangles'] },
      { name: 'Silver & Fashion', subs: ['Anklets & Rings', 'Earrings'] },
    ],
    products: [
      { name: 'Kundan Necklace Set', sku: 'JWL-001', catIdx: 0, subIdx: 0, cost: 6200, price: 8500, qty: 2, floor: 'Ground Floor', rack: 'Vault J-1' },
      { name: 'Silver Anklet Pair', sku: 'JWL-002', catIdx: 1, subIdx: 0, cost: 1500, price: 2200, qty: 3, floor: 'Ground Floor', rack: 'Vault J-2' },
      { name: 'Stone Studded Bangles', sku: 'JWL-003', catIdx: 0, subIdx: 1, cost: 2300, price: 3400, qty: 3, floor: '1st Floor', rack: 'Vault J-3' },
    ],
  },
  cosmetics: {
    categories: [
      { name: 'Skincare', subs: ['Serums & Oils', 'Face Wash & Cleansers'] },
      { name: 'Makeup', subs: ['Lipsticks', 'Compacts & Foundations'] },
    ],
    products: [
      { name: 'Vitamin C Glow Serum', sku: 'COS-001', catIdx: 0, subIdx: 0, cost: 420, price: 699, qty: 4, floor: 'Ground Floor', rack: 'Shelf M-1' },
      { name: 'Matte Lipstick Collection', sku: 'COS-002', catIdx: 1, subIdx: 0, cost: 310, price: 549, qty: 4, floor: 'Ground Floor', rack: 'Shelf M-2' },
      { name: 'Herbal Face Wash', sku: 'COS-003', catIdx: 0, subIdx: 1, cost: 190, price: 349, qty: 3, floor: '1st Floor', rack: 'Shelf M-3' },
    ],
  },
  pharmacy: {
    categories: [
      { name: 'Wellness & Devices', subs: ['BP Monitors', 'Thermometers'] },
      { name: 'Daily Care', subs: ['First Aid Kits', 'Supplements'] },
    ],
    products: [
      { name: 'Digital BP Monitor', sku: 'PHM-001', catIdx: 0, subIdx: 0, cost: 1250, price: 1850, qty: 3, floor: 'Ground Floor', rack: 'Rack P-1' },
      { name: 'Infrared Thermometer', sku: 'PHM-002', catIdx: 0, subIdx: 1, cost: 750, price: 1199, qty: 3, floor: 'Ground Floor', rack: 'Rack P-2' },
      { name: 'First Aid Care Kit', sku: 'PHM-003', catIdx: 1, subIdx: 0, cost: 280, price: 499, qty: 4, floor: '1st Floor', rack: 'Rack P-3' },
    ],
  },
  hardware: {
    categories: [
      { name: 'Power Tools', subs: ['Drills & Drivers', 'Grinders'] },
      { name: 'Hand Tools & Fasteners', subs: ['Wrench Sets', 'Safety Gear'] },
    ],
    products: [
      { name: 'Cordless Hammer Drill 18V', sku: 'HRD-001', catIdx: 0, subIdx: 0, cost: 2600, price: 3899, qty: 3, floor: 'Ground Floor', rack: 'Rack H-1' },
      { name: 'Chrome Vanadium Wrench Set', sku: 'HRD-002', catIdx: 1, subIdx: 0, cost: 850, price: 1350, qty: 4, floor: 'Ground Floor', rack: 'Rack H-2' },
      { name: 'Industrial Safety Helmet & Gloves', sku: 'HRD-003', catIdx: 1, subIdx: 1, cost: 420, price: 699, qty: 4, floor: '1st Floor', rack: 'Rack H-3' },
    ],
  },
  automotive: {
    categories: [
      { name: 'Engine & Filters', subs: ['Oil Filters', 'Brake Pads'] },
      { name: 'Car & Bike Accessories', subs: ['LED Headlights', 'Helmets & Covers'] },
    ],
    products: [
      { name: 'Ceramic Front Brake Pad Set', sku: 'AUT-001', catIdx: 0, subIdx: 1, cost: 900, price: 1450, qty: 4, floor: 'Ground Floor', rack: 'Rack V-1' },
      { name: 'High-Flow Engine Oil Filter', sku: 'AUT-002', catIdx: 0, subIdx: 0, cost: 280, price: 499, qty: 5, floor: 'Ground Floor', rack: 'Rack V-2' },
      { name: 'LED Projector Headlight Bulb', sku: 'AUT-003', catIdx: 1, subIdx: 0, cost: 1100, price: 1799, qty: 3, floor: '1st Floor', rack: 'Rack V-3' },
    ],
  },
  food: {
    categories: [
      { name: 'Packaged Foods', subs: ['Dry Fruits & Nuts', 'Spices & Masala'] },
      { name: 'Beverages', subs: ['Artisanal Tea & Coffee', 'Health Drinks'] },
    ],
    products: [
      { name: 'Premium California Almonds 500g', sku: 'FNB-001', catIdx: 0, subIdx: 0, cost: 420, price: 649, qty: 5, floor: 'Ground Floor', rack: 'Aisle G-1' },
      { name: 'Assam Gold Leaf Tea 250g', sku: 'FNB-002', catIdx: 1, subIdx: 0, cost: 210, price: 349, qty: 4, floor: 'Ground Floor', rack: 'Aisle G-2' },
      { name: 'Kashmiri Saffron Gift Box', sku: 'FNB-003', catIdx: 0, subIdx: 1, cost: 650, price: 999, qty: 3, floor: '1st Floor', rack: 'Aisle G-3' },
    ],
  },
  warehouse: {
    categories: [
      { name: 'Bulk Cartons', subs: ['Export Boxes', 'Pallet Lots'] },
      { name: 'Packaging & Supplies', subs: ['Stretch Wrap', 'Heavy Duty Tapes'] },
    ],
    products: [
      { name: 'Standard Corrugated Carton Bundle', sku: 'WHS-001', catIdx: 0, subIdx: 0, cost: 1200, price: 1850, qty: 4, floor: 'Ground Floor', rack: 'Bay W-1' },
      { name: 'Industrial Stretch Film Roll', sku: 'WHS-002', catIdx: 1, subIdx: 0, cost: 520, price: 850, qty: 5, floor: 'Ground Floor', rack: 'Bay W-2' },
      { name: 'Export Pallet Crate Unit', sku: 'WHS-003', catIdx: 0, subIdx: 1, cost: 2100, price: 3200, qty: 3, floor: '1st Floor', rack: 'Bay W-3' },
    ],
  },
  manufacturing: {
    categories: [
      { name: 'Raw Materials', subs: ['Metal Sheets', 'Polymer Granules'] },
      { name: 'Finished Assemblies', subs: ['Control Panels', 'Precision Valves'] },
    ],
    products: [
      { name: 'SS-304 Precision Valve Unit', sku: 'MFG-001', catIdx: 1, subIdx: 1, cost: 1450, price: 2299, qty: 4, floor: 'Ground Floor', rack: 'Line M-1' },
      { name: 'Industrial Control Relay Box', sku: 'MFG-002', catIdx: 1, subIdx: 0, cost: 2800, price: 4200, qty: 3, floor: '1st Floor', rack: 'Line M-2' },
      { name: 'Anodized Aluminum Plate Pack', sku: 'MFG-003', catIdx: 0, subIdx: 0, cost: 950, price: 1550, qty: 4, floor: 'Ground Floor', rack: 'Line M-3' },
    ],
  },
  default: {
    categories: [
      { name: 'Featured Items', subs: ['Best Sellers', 'New Arrivals'] },
      { name: 'Daily Essentials', subs: ['Value Packs', 'Store Combos'] },
    ],
    products: [
      { name: 'Store Signature Pack', sku: 'GEN-001', catIdx: 0, subIdx: 0, cost: 650, price: 999, qty: 4, floor: 'Ground Floor', rack: 'Rack A-1' },
      { name: 'Premium Retail Box', sku: 'GEN-002', catIdx: 0, subIdx: 1, cost: 980, price: 1499, qty: 3, floor: 'Ground Floor', rack: 'Rack A-2' },
      { name: 'Everyday Value Bundle', sku: 'GEN-003', catIdx: 1, subIdx: 0, cost: 300, price: 499, qty: 3, floor: '1st Floor', rack: 'Rack A-3' },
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
  if (t.includes('hardware') || t.includes('tool')) return BUSINESS_TEMPLATES.hardware;
  if (t.includes('auto') || t.includes('spare')) return BUSINESS_TEMPLATES.automotive;
  if (t.includes('food') || t.includes('beverage')) return BUSINESS_TEMPLATES.food;
  if (t.includes('warehouse') || t.includes('wholesale') || t.includes('logistic') || t.includes('supply')) {
    return BUSINESS_TEMPLATES.warehouse;
  }
  if (t.includes('manufactur')) return BUSINESS_TEMPLATES.manufacturing;
  return BUSINESS_TEMPLATES.default;
}

function generateUniqueEpc() {
  return `E280${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
}

async function seedDemoDataForClient({ clientId, businessType, userId }) {
  try {
    const template = resolveTemplate(businessType);
    const createdCats = [];
    const createdSubCats = [];

    for (const catDef of template.categories) {
      const cat = await Category.create({
        clientId,
        categoryName: catDef.name,
        description: `Demo ${catDef.name} category`,
        status: 'active',
      });
      createdCats.push(cat);

      const subsForCat = [];
      for (const subName of catDef.subs || []) {
        const sub = await Category.create({
          clientId,
          categoryName: subName,
          parentCategoryId: cat._id,
          description: `Demo ${subName} sub-category`,
          status: 'active',
        });
        subsForCat.push(sub);
      }
      createdSubCats.push(subsForCat);
    }

    const seededProducts = [];
    for (const item of template.products) {
      const category = createdCats[item.catIdx] || createdCats[0];
      const subCat = createdSubCats[item.catIdx]?.[item.subIdx] || null;
      const product = await Product.create({
        clientId,
        productName: item.name,
        SKU: item.sku,
        productCode: item.sku,
        categoryId: category ? category._id : null,
        subCategoryId: subCat ? subCat._id : null,
        description: `Demo ${businessType || 'Retail'} item`,
        costPrice: item.cost,
        sellingPrice: item.price,
        totalQuantity: item.qty,
        lowStockThreshold: 2,
        floor: item.floor || 'Ground Floor',
        rackLocation: item.rack,
        status: 'active',
      });
      seededProducts.push(product);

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

    // Seed 1 sample completed bill for Billing History & Returning Customer demo
    if (seededProducts.length > 0 && userId) {
      const firstProd = seededProducts[0];
      const demoAmount = Number(firstProd.sellingPrice || 0);
      await Invoice.create({
        clientId,
        invoiceNumber: `INV-DEMO-${Date.now().toString().slice(-4)}`,
        customerName: 'Rahul Verma (Demo)',
        customerPhone: '9876543210',
        paymentMethod: 'UPI',
        items: [
          {
            productId: firstProd._id,
            productName: firstProd.productName,
            SKU: firstProd.SKU,
            quantity: 1,
            unitPrice: demoAmount,
            lineTotal: demoAmount,
          },
        ],
        subtotal: demoAmount,
        discount: 0,
        gstPercent: 0,
        gstAmount: 0,
        grandTotal: demoAmount,
        billedBy: userId,
        status: 'completed',
      });
    }

    // Welcome notification in Help Inbox
    await Notification.create({
      clientId,
      type: 'system',
      targetRole: 'client',
      senderName: 'VizTags Team',
      senderRole: 'superadmin',
      title: `Welcome to VizTags (${businessType || 'Retail Store'})`,
      message: `Your demo ${businessType || 'store'} catalog, categories, sub-categories, racks, RFID tags, and sample bill are ready to explore.`,
    });
  } catch (err) {
    // Non-fatal: client creation should still succeed even if demo seed encounters an issue
    console.error('Demo client seed warning:', err.message);
  }
}

module.exports = { seedDemoDataForClient };
