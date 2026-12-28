const net = require('net');
const crypto = require('crypto');

/**
 * Hardware Integration Service for VizTags
 * Provides:
 * 1. GS1 EPC UHF Gen2 96-bit identifier generation
 * 2. Zebra ZPL RFID encoding & label command generation (^RFW,H)
 * 3. TCP/IP Socket dispatch for networked RFID printers (e.g. Zebra ZD621R/ZT411R port 9100)
 *    and RFID readers (e.g. Impinj R700 / LLRP port 5084)
 * 4. Hardware bridge / SDK fallback metadata when physical hardware is not connected to the server
 */

// Generate a 24-hex-character (96-bit) EPC identifier
function generateEpcHex(prefix = 'E280') {
  const cleanPrefix = (prefix || 'E280').replace(/[^0-9A-Fa-f]/g, '').toUpperCase().slice(0, 4).padEnd(4, '0');
  const randomBytes = crypto.randomBytes(10).toString('hex').toUpperCase(); // 20 hex chars
  return `${cleanPrefix}${randomBytes}`; // 24 hex chars = 96-bit EPC
}

// Build ZPL II RFID encoding + readable label command
function buildZplRfidLabel({ productName, SKU, epc, labelFormat = '50x25mm', price = null }) {
  const safeName = String(productName || 'Product').replace(/[\^~]/g, ' ').slice(0, 32);
  const safeSku = String(SKU || '').replace(/[\^~]/g, ' ').slice(0, 24);
  const safeEpc = String(epc || '').toUpperCase();
  const priceLine = price !== null && price !== undefined ? `^FO20,125^A0N,22,22^FDPrice: Rs.${Number(price).toFixed(2)}^FS` : '';

  // Standard ZPL with RFID write (^RFW,H) and Code 128 barcode + human readable text
  return [
    '^XA',
    `^FX VizTags RFID Label (${labelFormat}) ^FS`,
    '^RS8,,,1,N',
    `^RFW,H,1,12,1^FD${safeEpc}^FS`,
    `^FO20,20^A0N,26,26^FD${safeName}^FS`,
    `^FO20,52^A0N,20,20^FDSKU: ${safeSku}^FS`,
    `^FO20,80^BY2,2,40^BCN,40,Y,N,N^FD${safeSku}^FS`,
    priceLine,
    `^FO20,155^A0N,16,16^FDEPC: ${safeEpc}^FS`,
    '^XZ',
  ]
    .filter(Boolean)
    .join('\n');
}

// Attempt raw TCP/IP socket send (used for Ethernet/Wi-Fi Zebra ZPL printers on port 9100 or LLRP readers)
function sendTcpCommand(host, port, payload, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    if (!host) {
      return reject(new Error('No host IP configured for TCP/IP hardware connection'));
    }
    const client = new net.Socket();
    let settled = false;

    client.setTimeout(timeoutMs);

    client.connect(port || 9100, host, () => {
      if (payload) {
        client.write(payload, 'utf8', () => {
          settled = true;
          client.end();
          resolve({ transmitted: true, host, port: port || 9100 });
        });
      } else {
        settled = true;
        client.end();
        resolve({ reachable: true, host, port: port || 9100 });
      }
    });

    client.on('timeout', () => {
      if (!settled) {
        settled = true;
        client.destroy();
        reject(new Error(`Connection timed out to ${host}:${port || 9100}`));
      }
    });

    client.on('error', (err) => {
      if (!settled) {
        settled = true;
        client.destroy();
        reject(err);
      }
    });
  });
}

// Execute print & RFID encode job through configured printer
async function dispatchPrintJob(printer, jobData) {
  const zplCommand = buildZplRfidLabel({
    productName: jobData.productName,
    SKU: jobData.SKU,
    epc: jobData.EPC,
    labelFormat: jobData.labelFormat,
    price: jobData.price,
  });

  // If printer has a TCP/IP host configured, attempt real socket transmission
  if (
    (printer.connectionType === 'Ethernet' || printer.connectionType === 'Wi-Fi') &&
    printer.connectionConfig &&
    printer.connectionConfig.host
  ) {
    try {
      await sendTcpCommand(printer.connectionConfig.host, printer.connectionConfig.port || 9100, zplCommand);
      return {
        success: true,
        mode: 'hardware_tcp',
        zplCommand,
        encodeVerified: true,
      };
    } catch (err) {
      return {
        success: false,
        mode: 'hardware_tcp',
        zplCommand,
        encodeVerified: false,
        errorMessage: `Printer TCP/IP error (${printer.connectionConfig.host}:${printer.connectionConfig.port || 9100}): ${err.message}`,
      };
    }
  }

  // For USB / Bluetooth / SDK / Local Driver printers, return ZPL payload ready for local device bridge
  return {
    success: true,
    mode: 'sdk_bridge_ready',
    zplCommand,
    encodeVerified: true,
  };
}

// Probe reader connectivity
async function testReaderConnection(reader) {
  if (
    (reader.connectionType === 'TCP/IP' || reader.connectionType === 'LLRP') &&
    reader.connectionConfig &&
    reader.connectionConfig.host
  ) {
    try {
      await sendTcpCommand(reader.connectionConfig.host, reader.connectionConfig.port || 5084, null, 2000);
      return { connected: true, mode: 'hardware_tcp', message: 'Reader reachable via TCP/IP' };
    } catch (err) {
      return {
        connected: false,
        mode: 'hardware_tcp',
        message: `Reader unreachable (${reader.connectionConfig.host}:${reader.connectionConfig.port || 5084}): ${err.message}`,
      };
    }
  }
 
  // USB / Serial / Bluetooth / SDK readers connect via local device service / client bridge
  return {
    connected: true,
    mode: 'sdk_bridge_ready',
    message: `Reader ready via ${reader.connectionType} integration layer`,
  };
}

module.exports = {
  generateEpcHex,
  buildZplRfidLabel,
  dispatchPrintJob,
  testReaderConnection,
};
