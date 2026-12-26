const StoreProduct = require('../models/StoreProduct');
const StoreCategory = require('../models/StoreCategory');

const DEFAULT_STORE_CATEGORIES = [
  { name: 'RFID Tags', image: '/store/tag-hang.jpg' },
  { name: 'UHF Hang Tags', image: '/store/tag-hang.jpg' },
  { name: 'Thermal Sticker Labels', image: '/store/tag-roll.jpg' },
  { name: 'Jewellery Tags', image: '/store/tag-hang.jpg' },
  { name: 'Wash Care / Fabric Tags', image: '/store/tag-hang.jpg' },
  { name: 'Metal / Hard Tags', image: '/store/tag-roll.jpg' },
  { name: 'HF / NFC Tags', image: '/store/tag-hang.jpg' },
  { name: 'RFID Printers', image: '/store/printer-desktop.jpg' },
  { name: 'RFID Scanners', image: '/store/scanner-handheld.jpg' },
  { name: 'Ribbons & Consumables', image: '/store/acc-ribbon.jpg' },
  { name: 'Tagging Guns & Fasteners', image: '/store/acc-tagging-gun.jpg' },
  { name: 'Accessories', image: '/store/acc-tagging-gun.jpg' },
];

const DEFAULT_STORE_PRODUCTS = [
  // UHF Hang Tags
  {
    name: 'UHF Saree & Apparel Hang Tag',
    category: 'UHF Hang Tags',
    unitLabel: 'Pack of 500 Tags',
    price: 3500,
    mrp: 4200,
    image: '/store/tag-hang.jpg',
    specs: 'Passive UHF 860-960 MHz • Printable hang tag with loop',
  },
  // Thermal Sticker Labels
  {
    name: 'UHF Thermal Adhesive Sticker Roll (50x25mm)',
    category: 'Thermal Sticker Labels',
    unitLabel: 'Roll of 1000 Labels',
    price: 4200,
    mrp: 4999,
    image: '/store/tag-roll.jpg',
    specs: 'Standard Retail 50x25mm • Strong adhesive for boxes & pouches',
  },
  {
    name: 'UHF Warehouse / Carton Label Roll (75x50mm)',
    category: 'Thermal Sticker Labels',
    unitLabel: 'Roll of 500 Labels',
    price: 3200,
    mrp: 3800,
    image: '/store/tag-roll.jpg',
    specs: 'Long-range 75x50mm / 100x50mm • Ideal for racks & cartons',
  },
  // Jewellery Tags
  {
    name: 'Jewellery Flag RFID Tag',
    category: 'Jewellery Tags',
    unitLabel: 'Pack of 500 Tags',
    price: 4800,
    mrp: 5600,
    image: '/store/tag-hang.jpg',
    specs: 'Compact non-adhesive tail • Safe for delicate gold & diamond jewellery',
  },
  {
    name: 'Ring & Earring Loop Jewellery RFID Tag',
    category: 'Jewellery Tags',
    unitLabel: 'Pack of 500 Tags',
    price: 5200,
    mrp: 6100,
    image: '/store/tag-hang.jpg',
    specs: 'Micro UHF inlay • Tear-proof synthetic loop for rings, chains & bangles',
  },
  // Wash Care / Fabric Tags
  {
    name: 'Wash Care Satin Fabric RFID Tag',
    category: 'Wash Care / Fabric Tags',
    unitLabel: 'Roll of 500 Tags',
    price: 4500,
    mrp: 5400,
    image: '/store/tag-roll.jpg',
    specs: 'Soft stitchable / iron-on fabric tag • Safe for sarees, kurtis & garments',
  },
  // Metal / Hard Tags
  {
    name: 'Anti-Theft Hard Pin RFID Tag (EAS + UHF)',
    category: 'Metal / Hard Tags',
    unitLabel: 'Pack of 250 Tags',
    price: 5800,
    mrp: 6800,
    image: '/store/tag-hang.jpg',
    specs: 'Reusable hard security tag with pin • Ideal for showroom garments',
  },
  {
    name: 'On-Metal Rugged UHF RFID Tag',
    category: 'Metal / Hard Tags',
    unitLabel: 'Pack of 100 Tags',
    price: 4900,
    mrp: 5800,
    image: '/store/tag-roll.jpg',
    specs: 'Works on metal racks, jewellery trays & electronics boxes',
  },
  // HF / NFC Tags
  {
    name: 'HF / NFC Smart Tag Pack',
    category: 'HF / NFC Tags',
    unitLabel: 'Pack of 200 Tags',
    price: 2600,
    mrp: 3100,
    image: '/store/tag-hang.jpg',
    specs: '13.56 MHz HF/NFC • Short-range counter & phone tap compatible',
  },
  // RFID Printers
  {
    name: 'Desktop Thermal RFID Label Printer (USB / LAN)',
    category: 'RFID Printers',
    unitLabel: '1 Unit + Power & USB Cable',
    price: 28500,
    mrp: 33000,
    image: '/store/printer-desktop.jpg',
    specs: '300 DPI • Encodes & prints 50x25mm / 75x50mm / Jewellery tags',
  },
  {
    name: 'Industrial High-Speed RFID Printer (USB / Ethernet / Wi-Fi)',
    category: 'RFID Printers',
    unitLabel: '1 Heavy-Duty Unit',
    price: 62000,
    mrp: 72000,
    image: '/store/printer-industrial.jpg',
    specs: 'Metal body • High-volume bulk RFID encoding & label printing',
  },
  {
    name: 'Portable Bluetooth RFID Label Printer',
    category: 'RFID Printers',
    unitLabel: '1 Handheld Unit + Charger',
    price: 19500,
    mrp: 23000,
    image: '/store/printer-portable.jpg',
    specs: 'Wireless Bluetooth • Print & replace damaged tags on the floor',
  },
  // RFID Scanners
  {
    name: 'Handheld UHF RFID Gun Reader (Bluetooth / USB)',
    category: 'RFID Scanners',
    unitLabel: '1 Reader + Charging Dock',
    price: 24000,
    mrp: 28500,
    image: '/store/scanner-handheld.jpg',
    specs: 'Up to 6m read range • Fast stock verification & bulk rack scan',
  },
  {
    name: 'Desktop USB RFID Counter Reader / Encoder',
    category: 'RFID Scanners',
    unitLabel: '1 Desktop Pad + USB Cable',
    price: 9500,
    mrp: 11500,
    image: '/store/scanner-usb.jpg',
    specs: 'Plug & play USB • Ideal for Checkout billing & Return desk',
  },
  {
    name: 'Fixed Gate / Doorway UHF RFID Reader',
    category: 'RFID Scanners',
    unitLabel: '1 Gate Antenna + Controller',
    price: 45000,
    mrp: 52000,
    image: '/store/scanner-gate.jpg',
    specs: 'Ethernet / PoE • Entry-exit tracking & anti-theft gate alert',
  },
  // Ribbons & Consumables
  {
    name: 'Thermal Transfer Ribbon Roll (Wax-Resin)',
    category: 'Ribbons & Consumables',
    unitLabel: 'Pack of 4 Rolls (110mm x 300m)',
    price: 1400,
    mrp: 1800,
    image: '/store/acc-ribbon.jpg',
    specs: 'Smudge-proof dark print • Compatible with all RFID printers',
  },
  // Tagging Guns & Fasteners
  {
    name: 'Apparel Tagging Gun & Nylon Fasteners Kit',
    category: 'Tagging Guns & Fasteners',
    unitLabel: '1 Gun + 5000 Fasteners',
    price: 650,
    mrp: 899,
    image: '/store/acc-tagging-gun.jpg',
    specs: 'Fine needle • Safe for Banarasi, silk & designer sarees',
  },
];

async function ensureStoreCategoriesSeeded() {
  const count = await StoreCategory.countDocuments();
  if (count === 0) {
    await StoreCategory.insertMany(DEFAULT_STORE_CATEGORIES);
  }
}

async function ensureStoreCatalogSeeded() {
  await ensureStoreCategoriesSeeded();
  const count = await StoreProduct.countDocuments();
  if (count === 0) {
    await StoreProduct.insertMany(DEFAULT_STORE_PRODUCTS);
  }
}

module.exports = { ensureStoreCatalogSeeded, ensureStoreCategoriesSeeded };
