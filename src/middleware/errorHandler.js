const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid identifier format for ${err.path}`;
  }

  if (err.code === 11000) {
    statusCode = 409;
    const fields = Object.keys(err.keyValue || {}).join(', ');
    message = `Duplicate value for field(s): ${fields}`;
  }

  if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors)
      .map((val) => val.message)
      .join(', ');
  }

  // Never expose raw OpenSSL / MongoDB connection / internal 500 errors to the frontend
  const isInternalInfraError =
    statusCode >= 500 ||
    /openssl|tlsv1|ssl3_read_bytes|Mongo|ECONNREFUSED|ETIMEDOUT|ENOTFOUND/i.test(message);

  if (isInternalInfraError) {
    console.error('[Server Error]', err);
    statusCode = 500;
    message = 'Unable to connect to the server right now. Please try again in a moment.';
  }

  res.status(statusCode).json({
    success: false,
    message,
  });
};

module.exports = errorHandler;
