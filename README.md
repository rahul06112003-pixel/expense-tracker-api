# FinWise AI – Backend API

FinWise AI is a full-stack personal finance management platform. This repository contains the backend REST API built with Node.js, Express.js, and MongoDB. It provides secure authentication, financial transaction management, reports, IPO management, and an AI-powered financial assistant.

## 🚀 Features

### 1. Authentication and Security
- User registration and login.
- JWT-based authentication using HTTP-only cookies.
- Password hashing using bcrypt.
- Protected routes and authentication middleware.
- Request validation and error handling.

### 2. Expense Management
- Create, read, update, and delete expenses.
- Category-based expense management.
- Search, filtering, sorting, and pagination.
- User-specific transaction management.

### 3. Income Management
- Add and manage income transactions.
- Update and delete income records.
- Category-wise income organization.

### 4. Financial Reports
- Category-wise expense reports.
- Monthly financial reports.
- Monthly income reports.
- Overall financial statistics.
- MongoDB aggregation for financial analysis.

### 5. AI Finance Assistant
- Integrated Google Gemini API.
- AI-powered financial summaries.
- Spending pattern analysis.
- Personalized budgeting suggestions.
- Financial-context-based responses.

### 6. IPO Management
- Upcoming, open, closed, and listed IPO information.
- Detailed IPO information and price bands.
- Integration with Upstox market-data services.
- IPO investor profile management.
- IPO application tracking.
- IPO allotment checking workflow.

### 7. Investor Profile Security
- PAN encryption using AES-256-GCM.
- HMAC-based duplicate PAN detection.
- Masked PAN responses.
- Consent-based investor profile management.
- Secure investor data handling.

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Express.js 5 | Backend framework |
| MongoDB | NoSQL database |
| Mongoose | MongoDB object modeling |
| JWT | Authentication |
| bcrypt | Password hashing |
| express-validator | Request validation |
| Helmet | HTTP security headers |
| CORS | Cross-origin resource sharing |
| Morgan | HTTP request logging |
| express-rate-limit | Rate limiting |
| Swagger | API documentation |
| Google Gemini API | AI finance assistant |
| Upstox API | IPO market-data integration |

## 🏗️ Project Architecture

The backend follows a modular, controller-based architecture.

```text
src/
├── config/
│   ├── db.js
│   ├── env.js
│   └── swagger.js
│
├── controller/
│   ├── authController.js
│   ├── expenseController.js
│   ├── incomeController.js
│   ├── reportController.js
│   ├── aiController.js
│   ├── ipoController.js
│   ├── investorProfileController.js
│   ├── ipoApplicationController.js
│   └── ipoAllotmentController.js
│
├── middleware/
│   ├── authMiddleware.js
│   ├── errorMiddleware.js
│   ├── validationMiddleware.js
│   ├── allowField.js
│   └── rateLimiter.js
│
├── models/
│   ├── user.js
│   ├── expenseModel.js
│   ├── incomeModel.js
│   ├── ipoModel.js
│   ├── investorProfileModel.js
│   └── ipoApplicationModel.js
│
├── routes/
│   ├── authRoutes.js
│   ├── expenseRoutes.js
│   ├── incomeRoutes.js
│   ├── reportRoutes.js
│   ├── aiRoutes.js
│   ├── ipoRoutes.js
│   ├── investorProfileRoutes.js
│   ├── ipoApplicationRoutes.js
│   └── ipoAllotmentRoutes.js
│
├── services/
│   ├── geminiService.js
│   ├── ipoService.js
│   ├── upstoxIpoService.js
│   ├── allotmentService.js
│   └── registrarService.js
│
├── utils/
├── validators/
└── server.js

tests/
.env.example
```

## ⚙️ Installation and Setup

### Prerequisites

- Node.js (LTS version recommended).
- npm.
- MongoDB Atlas account or local MongoDB installation.
- Google Gemini API key (for AI features).

### 1. Clone the repository

```bash
git clone https://github.com/rahul06112003-pixel/expense-tracker-api.git
```

### 2. Navigate to the project directory

```bash
cd expense-tracker-api
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file in the root directory using the provided `.env.example` file as a reference.

```env
PORT=3000

MONGO_URI=your_mongodb_connection_string

JWT_SECRET=your_secret_key

CLIENT_URL=http://localhost:5173

UPSTOX_ANALYTICS_TOKEN=your_upstox_analytics_token
UPSTOX_ACCESS_TOKEN=your_upstox_access_token

PAN_ENCRYPTION_KEY=your_64_hex_char_32_byte_aes_256_gcm_key
PAN_HMAC_KEY=your_32_plus_char_hmac_sha256_secret
PAN_KEY_VERSION=1

GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

Configure optional provider-specific variables when using the corresponding integrations.

**Important:** Never upload your actual `.env` file, database credentials, JWT secrets, API tokens, or PAN encryption keys to GitHub.

### 5. Start the server

```bash
npm start
```

The server runs on port `3000` by default, or the port configured in your environment.

## 📡 API Endpoints

| Base Route | Description |
|---|---|
| `/api/auth` | User registration, login, current user, and logout |
| `/api/expense` | Expense CRUD operations |
| `/api/income` | Income CRUD operations |
| `/api/report` | Financial reports and statistics |
| `/api/ai` | AI finance assistant |
| `/api/ipos` | IPO listings and details |
| `/api/investor-profiles` | Investor profile management |
| `/api/ipo-applications` | IPO application management |
| `/api/ipo-allotment` | IPO allotment verification |

Most personal finance endpoints require authentication. IPO listing and detail endpoints provide read-only market information.

## 📚 API Documentation

This project uses Swagger for API documentation.

After starting the backend, open:

```text
http://localhost:3000/api-docs
```

You can explore the available API endpoints and their request/response documentation through Swagger UI.

## 🔐 Security Features

- JWT-based authentication.
- HTTP-only authentication cookies.
- Password hashing with bcrypt.
- PAN encryption using AES-256-GCM.
- HMAC-based PAN duplicate detection.
- Input validation and field allow-listing.
- Rate limiting to protect API endpoints.
- Helmet security headers.
- PAN redaction before sending conversation text to the AI provider.
- CORS configuration for the authorized frontend origin.

## 🧪 Testing

Run the configured test command:

```bash
npm test
```

The current npm test script executes the investor profile test suite.

## 🚀 Deployment

The backend can be deployed using platforms such as Render.

### Deployment Configuration

- **Build Command:** `npm install`
- **Start Command:** `npm start`

Configure the required environment variables in the hosting platform.

For production:

1. Set `MONGO_URI` to your production database connection string.
2. Set a secure `JWT_SECRET`.
3. Configure all required API credentials.
4. Set `CLIENT_URL` to your deployed frontend origin.
5. Configure the frontend's `VITE_API_URL` with the deployed backend URL.
6. Verify the `/health` endpoint after deployment.

### Health Check

```http
GET /health
```

Example response:

```json
{
  "status": "UP",
  "timestamp": "2026-12-19T00:00:00.000Z"
}
```

## 🔗 Related Repository

**Frontend Repository:**  
https://github.com/rahul06112003-pixel/expense-tracker-frontend

---

**FinWise AI – Manage Your Money Smarter with AI.**
