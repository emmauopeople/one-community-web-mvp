import { recoveryRouter } from './services/accountRecovery.js';
import { query } from '../db.js';
import feedbackRoutes from "./routes/feedback.js";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import cors from "cors";

import reviewRoutes from "./routes/reviews.js";
import healthRoutes from "./routes/health.js";
import authRoutes from "./routes/auth.js";
import { sessionMiddleware } from "./middleware/session.js";
import adminRoutes from "./routes/admin.js";
import smartSearchRoutes from "./routes/smartSearch.js";
import skillsRoutes from "./routes/skills.js";
import eventsRoutes from "./routes/events.js";
import analyticsRoutes from "./routes/analytics.js";
import mediaRoutes from "./routes/media.js";
import contactRoutes from "./routes/contact.js";
import profileRoutes from "./routes/profile.js";
import metricsRoutes from "./routes/metrics.js";
import supportRoutes from "./routes/support.js";

const app = express();
// The optional tunnel gateway overwrites forwarding headers and is the only public API hop.
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.use(helmet());
app.use("/metrics", metricsRoutes);

// Allow both production domains + localhost for development
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:8080').split(',').map(s => s.trim());

app.use(
  cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (mobile apps, curl, etc.)
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
  }),
);

app.use(express.json());
app.use(sessionMiddleware());
app.use(async (req,res,next)=>{
 if(!req.session?.user)return next();
 try {
  const result=await query('SELECT auth_version,status FROM users WHERE id=$1',[req.session.user.id]);
  const user=result.rows[0];
  if(!user || user.status!=='active' || user.auth_version!==(req.session.user.authVersion||0))req.session=null;
  next();
 }catch{return res.status(503).json({error:'Unable to verify your session.'});}
});

// Basic rate limit for auth endpoints (MVP)
app.use(
  "/auth",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.use(healthRoutes);
app.use('/auth/recovery', recoveryRouter({query,scope:'public'}));
app.use(authRoutes);
app.use(adminRoutes);
app.use(smartSearchRoutes);
app.use(skillsRoutes);
app.use("/events", eventsRoutes);
app.use(analyticsRoutes);
app.use(mediaRoutes);
app.use(contactRoutes);
app.use(supportRoutes);
app.use(profileRoutes);

app.get("/api/hello", (req, res) =>
  res.json({
    message: "Hello from 1community backend up 👋",
    env: process.env.NODE_ENV || "dev",
    time: new Date().toISOString(),
  }),
);

app.use(reviewRoutes);

app.use(feedbackRoutes);
export default app;
