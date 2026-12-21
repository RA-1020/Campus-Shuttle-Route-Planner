// All configuration comes from environment variables (see .env.example).
const env = process.env;

export const config = {
  env: env.NODE_ENV || 'development',
  port: Number(env.PORT) || 4000,
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/campus-shuttle',
  jwtSecret: env.JWT_SECRET,
  cookieSecure: env.NODE_ENV === 'production',
  clientOrigin: env.CLIENT_ORIGIN || 'http://localhost:5173',
  timezone: env.TIMEZONE || 'Asia/Karachi',
  // Built-in sensor simulator: 'on' (default) or 'off' when real devices or
  // the separate device simulator (npm run devices) send readings.
  simulator: (env.SIMULATOR || (env.NODE_ENV === 'test' ? 'off' : 'on')) === 'on',
  // Off by default: the live system follows real campus time. Set DEMO_CLOCK=on to
  // replay a weekday outside service hours (handy for demos at night or weekends).
  demoClock: env.DEMO_CLOCK === 'on',
};

export const isProduction = config.env === 'production';

if (!config.jwtSecret || config.jwtSecret.length < 32) {
  if (isProduction) {
    throw new Error('JWT_SECRET must be set to at least 32 characters in production.');
  }
  // Development and tests only: never used in production.
  config.jwtSecret = 'dev-only-secret-change-me-dev-only-secret';
}
