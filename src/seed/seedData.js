require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const Client = require('../models/Client');
const Category = require('../models/Category');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const Reader = require('../models/Reader');
const Printer = require('../models/Printer');
const InventoryTransaction = require('../models/InventoryTransaction');
const PlatformSettings = require('../models/PlatformSettings');

async function seed() {
  await connectDB();

  const existingSuperAdmin = await User.findOne({ email: 'superadmin@viztags.com' });
  if (existingSuperAdmin) {
    console.log('Seed data already exists. Skipping.');
    await mongoose.disconnect();
    return;
  }

  console.log('Seeding VIZtags initial platform & multi-tenant data...');

  await PlatformSettings.create({});

  // 1. Super Admin
  const superAdmin = await User.create({
    name: 'Platform Super Admin',
    email: 'superadmin@viztags.com',
    password: 'Password123!',
    role: 'superadmin',
    status: 'active',
  });

  // 2. Clients
  const client1 = await Client.create({
    businessName: 'Aura Fine Jewellery',
    ownerName: 'Meera Kapoor',
    email: 'aura@viztags.com',
    phone: '+1-555-0142',
    address: '420 Diamond District, New York, NY',
    businessType: 'Jewellery',
    status: 'active',
    multiLocationEnabled: true,
    settings: { duplicateReadWindowMs: 5000, lowStockThreshold: 5, defaultTagType: 'Passive UHF', defaultLabelFormat: 'Jewellery-Flag', currency: 'INR' },
  });

  const client2 = await Client.create({
    businessName: 'Urban Thread Apparel',
    ownerName: 'Liam Carter',
    email: 'urban@viztags.com',
    phone: '+1-555-0188',
    address: '88 Fashion Ave, Chicago, IL',
    businessType: 'Clothing & Garment',
    status: 'active',
    multiLocationEnabled: false,
    settings: { duplicateReadWindowMs: 5000, lowStockThreshold: 10, defaultTagType: 'Passive UHF', defaultLabelFormat: '50x25mm', currency: 'INR' },
  });

  // 3. Admin assigned to client1 & client2
  const adminUser = await User.create({
    name: 'Operations Admin',
    email: 'admin@viztags.com',
    password: 'Password123!',
    role: 'admin',
    assignedClients: [client1._id, client2._id],
    status: 'active',
  });

  client1.assignedAdminId = adminUser._id;
  client2.assignedAdminId = adminUser._id;
  await client1.save();
  await client2.save();

  // 4. Client Users
  const clientUser1 = await User.create({
    name: 'Meera Kapoor',
    email: 'aura@viztags.com',
    password: 'Password123!',
    role: 'client',
    clientId: client1._id,
    status: 'active',
  });

  await User.create({
    name: 'Liam Carter',
    email: 'urban@viztags.com',
    password: 'Password123!',
    role: 'client',
    clientId: client2._id,
    status: 'active',
  });

  // 5. Categories & Products for Client 1
  const catRings = await Category.create({ clientId: client1._id, categoryName: 'Gold Rings', description: '22K & 18K Gold Rings' });
  const catNecklaces = await Category.create({ clientId: client1._id, categoryName: 'Necklaces', description: 'Diamond & Gold Necklaces' });

  const prod1 = await Product.create({
    clientId: client1._id,
    productName: '18K Solitaire Diamond Ring',
    SKU: 'AUR-RNG-001',
    productCode: '8901001',
    categoryId: catRings._id,
    description: '0.75ct Solitaire Diamond in 18K Yellow Gold',
    costPrice: 950,
    sellingPrice: 1450,
    totalQuantity: 4,
    lowStockThreshold: 5,
  });

  const prod2 = await Product.create({
    clientId: client1._id,
    productName: '22K Heritage Gold Necklace',
    SKU: 'AUR-NCK-002',
    productCode: '8901002',
    categoryId: catNecklaces._id,
    description: 'Traditional handcrafted 22K gold necklace',
    costPrice: 2100,
    sellingPrice: 2890,
    totalQuantity: 8,
    lowStockThreshold: 3,
  });

  // 6. RFID Tags for Client 1
  await RfidTag.create([
    {
      clientId: client1._id,
      productId: prod1._id,
      EPC: 'E28011700000020112345601',
      tagType: 'Passive UHF',
      status: 'active',
      assignedAt: new Date(),
      history: [{ action: 'ASSIGNED', productId: prod1._id, performedBy: clientUser1._id, notes: 'Initial tag assignment' }],
    },
    {
      clientId: client1._id,
      productId: prod2._id,
      EPC: 'E28011700000020112345602',
      tagType: 'Passive UHF',
      status: 'active',
      assignedAt: new Date(),
      history: [{ action: 'ASSIGNED', productId: prod2._id, performedBy: clientUser1._id, notes: 'Initial tag assignment' }],
    },
  ]);

  // 7. Hardware (Reader & Printer) for Client 1
  await Reader.create({
    clientId: client1._id,
    readerName: 'Showroom Counter Reader',
    manufacturer: 'Impinj',
    model: 'R700 RAIN RFID',
    serialNumber: 'IMP-R700-88412',
    readerType: 'Desktop',
    connectionType: 'SDK',
    status: 'connected',
    lastConnectedAt: new Date(),
  });

  await Printer.create({
    clientId: client1._id,
    printerName: 'Jewellery Label Encoder',
    manufacturer: 'Zebra',
    model: 'ZD621R',
    connectionType: 'SDK',
    supportedFormats: ['Jewellery-Flag', '50x25mm', '75x50mm'],
    status: 'online',
  });

  await InventoryTransaction.create([
    {
      clientId: client1._id,
      productId: prod1._id,
      transactionType: 'stock_in',
      quantity: 4,
      previousQuantity: 0,
      newQuantity: 4,
      reference: 'OPENING-STOCK',
      performedBy: clientUser1._id,
      remarks: 'Opening inventory',
    },
    {
      clientId: client1._id,
      productId: prod2._id,
      transactionType: 'stock_in',
      quantity: 8,
      previousQuantity: 0,
      newQuantity: 8,
      reference: 'OPENING-STOCK',
      performedBy: clientUser1._id,
      remarks: 'Opening inventory',
    },
  ]);

  console.log('Seed completed successfully!');
  console.log('Demo Credentials (Password: Password123!):');
  console.log('  Super Admin: superadmin@viztags.com');
  console.log('  Admin:       admin@viztags.com');
  console.log('  Client 1:    aura@viztags.com');
  console.log('  Client 2:    urban@viztags.com');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed error:', err);
  process.exit(1);
});
