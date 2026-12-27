const StoreProduct = require('../models/StoreProduct');
const StoreCategory = require('../models/StoreCategory');

const DEFAULT_STORE_CATEGORIES = [
  { name: 'RFID Tags', image: '/store/barcode-rfid-tag.jpg' },
  { name: 'UHF Hang Tags', image: '/store/tag-hang.jpg' },
  { name: 'Thermal Sticker Labels', image: '/store/tag-roll.jpg' },
  { name: 'Jewellery Tags', image: '/store/tag-jewellery-flag.jpg' },
  { name: 'Wash Care / Fabric Tags', image: '/store/tag-wash-care.jpg' },
  { name: 'Metal / Hard Tags', image: '/store/tag-hard-pin.jpg' },
  { name: 'HF / NFC Tags', image: '/store/tag-hf-nfc.jpg' },
  { name: 'RFID Printers', image: '/store/printer-desktop.jpg' },
  { name: 'RFID Scanners', image: '/store/scanner-handheld.jpg' },
  { name: 'Ribbons & Consumables', image: '/store/acc-ribbon.jpg' },
  { name: 'Tagging Guns & Fasteners', image: '/store/acc-tagging-gun.jpg' },
  { name: 'Accessories', image: '/store/acc-tagging-gun.jpg' },
];

const DEFAULT_STORE_PRODUCTS = [
  // RFID Tags
  {
    name: 'Barcode RFID Adhesive Tag',
    category: 'RFID Tags',
    unitLabel: '₹1 / Tag (Min 500)',
    price: 1,
    mrp: 2,
    minQty: 500,
    image: '/store/barcode-rfid-tag.jpg',
    specs: 'Printable barcode + RFID adhesive tag • ₹1 per tag • Minimum order: 500 tags',
  },
  // UHF Hang Tags
  {
    name: 'UHF Saree & Apparel Hang Tag',
    category: 'UHF Hang Tags',
    unitLabel: '₹2 / Tag (Min 500)',
    price: 2,
    mrp: 3,
    minQty: 500,
    image: '/store/tag-hang.jpg',
    specs: 'Passive UHF 860-960 MHz • Printable hang tag with loop • Min 500 tags',
  },
  // Thermal Sticker Labels
  {
    name: 'UHF Thermal Adhesive Sticker Roll (50x25mm)',
    category: 'Thermal Sticker Labels',
    unitLabel: '₹1 / Tag (Min 500)',
    price: 1,
    mrp: 2,
    minQty: 500,
    image: '/store/tag-roll.jpg',
    specs: 'Standard Retail 50x25mm • Strong adhesive for boxes & pouches • Min 500 tags',
  },
  {
    name: 'UHF Warehouse / Carton Label Roll (75x50mm)',
    category: 'Thermal Sticker Labels',
    unitLabel: '₹2 / Tag (Min 500)',
    price: 2,
    mrp: 3,
    minQty: 500,
    image: '/store/tag-roll.jpg',
    specs: 'Long-range 75x50mm / 100x50mm • Ideal for racks & cartons • Min 500 tags',
  },
  // Jewellery Tags
  {
    name: 'Jewellery Flag RFID Tag',
    category: 'Jewellery Tags',
    unitLabel: '₹2 / Tag (Min 500)',
    price: 2,
    mrp: 4,
    minQty: 500,
    image: '/store/tag-jewellery-flag.jpg',
    specs: 'Compact non-adhesive tail • Safe for delicate gold & diamond jewellery • Min 500 tags',
  },
  {
    name: 'Ring & Earring Loop Jewellery RFID Tag',
    category: 'Jewellery Tags',
    unitLabel: '₹2 / Tag (Min 500)',
    price: 2,
    mrp: 4,
    minQty: 500,
    image: '/store/tag-jewellery-loop.jpg',
    specs: 'Micro UHF inlay • Tear-proof synthetic loop for rings, chains & bangles • Min 500 tags',
  },
  // Wash Care / Fabric Tags
  {
    name: 'Wash Care Satin Fabric RFID Tag',
    category: 'Wash Care / Fabric Tags',
    unitLabel: '₹2 / Tag (Min 500)',
    price: 2,
    mrp: 3,
    minQty: 500,
    image: '/store/tag-wash-care.jpg',
    specs: 'Soft stitchable / iron-on fabric tag • Safe for sarees & garments • Min 500 tags',
  },
  // Metal / Hard Tags
  {
    name: 'Anti-Theft Hard Pin RFID Tag (EAS + UHF)',
    category: 'Metal / Hard Tags',
    unitLabel: '₹4 / Tag (Min 500)',
    price: 4,
    mrp: 6,
    minQty: 500,
    image: '/store/tag-hard-pin.jpg',
    specs: 'Reusable hard security tag with pin • Ideal for showroom garments • Min 500 tags',
  },
  {
    name: 'On-Metal Rugged UHF RFID Tag',
    category: 'Metal / Hard Tags',
    unitLabel: '₹3 / Tag (Min 500)',
    price: 3,
    mrp: 5,
    minQty: 500,
    image: '/store/tag-on-metal.jpg',
    specs: 'Works on metal racks, jewellery trays & electronics boxes • Min 500 tags',
  },
  // HF / NFC Tags
  {
    name: 'HF / NFC Smart Tag Pack',
    category: 'HF / NFC Tags',
    unitLabel: '₹2 / Tag (Min 500)',
    price: 2,
    mrp: 3,
    minQty: 500,
    image: '/store/tag-hf-nfc.jpg',
    specs: '13.56 MHz HF/NFC • Short-range counter & phone tap compatible • Min 500 tags',
  },
  // RFID Printers
  {
    name: 'Desktop Thermal RFID Label Printer (USB / LAN)',
    category: 'RFID Printers',
    unitLabel: '1 Unit + Power & USB Cable',
    price: 18500,
    mrp: 22000,
    minQty: 1,
    image: '/store/printer-desktop.jpg',
    specs: '300 DPI • Encodes & prints 50x25mm / 75x50mm / Jewellery tags',
  },
  {
    name: 'Industrial High-Speed RFID Printer (USB / Ethernet / Wi-Fi)',
    category: 'RFID Printers',
    unitLabel: '1 Heavy-Duty Unit',
    price: 42000,
    mrp: 49000,
    minQty: 1,
    image: '/store/printer-industrial.jpg',
    specs: 'Metal body • High-volume bulk RFID encoding & label printing',
  },
  {
    name: 'Portable Bluetooth RFID Label Printer',
    category: 'RFID Printers',
    unitLabel: '1 Handheld Unit + Charger',
    price: 12500,
    mrp: 15500,
    minQty: 1,
    image: '/store/printer-portable.jpg',
    specs: 'Wireless Bluetooth • Print & replace damaged tags on the floor',
  },
  // RFID Scanners
  {
    name: 'Handheld UHF RFID Gun Reader (Bluetooth / USB)',
    category: 'RFID Scanners',
    unitLabel: '1 Reader + Charging Dock',
    price: 15500,
    mrp: 19000,
    minQty: 1,
    image: '/store/scanner-handheld.jpg',
    specs: 'Up to 6m read range • Fast stock verification & bulk rack scan',
  },
  {
    name: 'Desktop USB RFID Counter Reader / Encoder',
    category: 'RFID Scanners',
    unitLabel: '1 Desktop Pad + USB Cable',
    price: 5500,
    mrp: 7200,
    minQty: 1,
    image: '/store/scanner-usb.jpg',
    specs: 'Plug & play USB • Ideal for Checkout billing & Return desk',
  },
  {
    name: 'Fixed Gate / Doorway UHF RFID Reader',
    category: 'RFID Scanners',
    unitLabel: '1 Gate Antenna + Controller',
    price: 28000,
    mrp: 34000,
    minQty: 1,
    image: '/store/scanner-gate.jpg',
    specs: 'Ethernet / PoE • Entry-exit tracking & anti-theft gate alert',
  },
  // Ribbons & Consumables
  {
    name: 'Thermal Transfer Ribbon Roll (Wax-Resin)',
    category: 'Ribbons & Consumables',
    unitLabel: 'Pack of 4 Rolls (110mm x 300m)',
    price: 950,
    mrp: 1300,
    minQty: 1,
    image: '/store/acc-ribbon.jpg',
    specs: 'Smudge-proof dark print • Compatible with all RFID printers',
  },
  // Tagging Guns & Fasteners
  {
    name: 'Apparel Tagging Gun & Nylon Fasteners Kit',
    category: 'Tagging Guns & Fasteners',
    unitLabel: '1 Gun + 5000 Fasteners',
    price: 450,
    mrp: 650,
    minQty: 1,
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
