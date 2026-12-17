const express = require("express")
const app = express()
const connectDB = require('./config/db')
const authRouter = require("./routes/authRoutes")
const errorHandler = require("./middleware/errorMiddleware")
const cookieParser = require("cookie-parser")
const expenseRouter = require("./routes/expenseRoutes")
const reportRouter = require("./routes/reportRoutes")
const config = require("./config/env")
const helmet = require("helmet")
const cors = require("cors")
const limiter = require("./middleware/rateLimiter")
const morgan = require("morgan")
const swaggerUi = require("swagger-ui-express");
const swaggerSpec = require("./config/swagger");
const incomeRouter = require("./routes/incomeRoutes")
const ipoRouter = require("./routes/ipoRoutes");
const investorProfileRouter = require("./routes/investorProfileRoutes");
const ipoApplicationRouter = require("./routes/ipoApplicationRoutes");
const ipoAllotmentRouter = require("./routes/ipoAllotmentRoutes");
const aiRouter = require("./routes/aiRoutes");





app.use(morgan("dev"))

app.use(express.json())

app.use(cookieParser())

app.use(
    cors({
        origin: config.clientUrl,
        credentials: true
    })
)

app.use(helmet())

app.use(
    "/api-docs",
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec)
);

app.use(limiter)



app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Expense Tracker API is running 🚀",
    });
});

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "UP",
        timestamp: new Date().toISOString(),
    });
});




app.use('/api/auth', authRouter)

app.use('/api/expense', expenseRouter)

app.use('/api/report', reportRouter)

app.use('/api/income', incomeRouter)

app.use("/api/ipos", ipoRouter)

app.use("/api/investor-profiles", investorProfileRouter)

app.use("/api/ipo-applications", ipoApplicationRouter)

app.use("/api/ipo-allotment", ipoAllotmentRouter)

app.use("/api/ai", aiRouter)






app.use(errorHandler)



async function start() {
    try {
        await connectDB()
        app.listen(config.port, () => {
            console.log(`Server is running on ${config.port}`)
        })
    } catch (error) {
        console.error(error)
        process.exit(1)
    }

}


start()
