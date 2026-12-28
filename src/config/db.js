const dns = require('dns');
const mongoose = require('mongoose');

if (typeof dns.setDefaultResultOrder === 'function') {
  dns.setDefaultResultOrder('ipv4first');
}

const connectDB = async (retryCount = 0) => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      family: 4,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
    return conn;
  } catch (error) {
    console.error(`MongoDB Connection Error: ${error.message}`);
    if (retryCount < 5) {
      console.log(`Retrying MongoDB connection in 5s (attempt ${retryCount + 1}/5)...`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
      return connectDB(retryCount + 1);
    }
    process.exit(1);
  }
};

mongoose.connection.on('error', (err) => {
  console.warn('MongoDB runtime connection warning:', err.message);
});

module.exports = connectDB;
