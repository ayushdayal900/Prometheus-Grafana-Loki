const express = require("express");
const responseTime = require("response-time");
const { createLogger, transports, format } = require("winston");
const LokiTransport = require("winston-loki");
const client = require("prom-client");

const { doSomeHeavyTask } = require("./util");

const app = express();
const PORT = process.env.PORT || 8000;

/* -------------------- LOGGER -------------------- */

const logger = createLogger({
    level: "info",
    format: format.combine(
        format.timestamp(),
        format.json()
    ),
    transports: [
        new LokiTransport({
            labels:{
                appName: "express"
            },
            host: "http://127.0.0.1:3100",
            labels: {
                app: "nodejs-app"
            },
            json: true,
            replaceTimestamp: true,
            onConnectionError: (err) => {
                console.error("Loki Error:", err);
            }
        }),
        new transports.Console()
    ]
});

/* -------------------- PROMETHEUS -------------------- */

client.collectDefaultMetrics({
    register: client.register,
});

const reqResTime = new client.Histogram({
    name: "http_express_req_res_duration_ms",
    help: "Duration of HTTP requests in milliseconds",
    labelNames: ["method", "route", "status_code"],
    buckets: [1, 50, 100, 200, 400, 500, 800, 1000, 2000],
});

const totalReqCounter = new client.Counter({
    name: "total_requests",
    help: "Total number of requests",
});

/* -------------------- MIDDLEWARE -------------------- */

app.use(
    responseTime((req, res, time) => {
        totalReqCounter.inc();

        reqResTime
            .labels(
                req.method,
                req.route?.path || req.path,
                String(res.statusCode)
            )
            .observe(time);
    })
);

/* -------------------- ROUTES -------------------- */

app.get("/", (req, res) => {
    logger.info("Request received", {
        route: "/",
        method: req.method,
    });

    res.json({
        status: "Success",
        message: "Server is running",
    });
});

app.get("/slow", async (req, res) => {
    try {
        logger.info("Request received", {
            route: "/slow",
            method: req.method,
        });

        const timeTaken = await doSomeHeavyTask();

        res.json({
            status: "Success",
            message: `Heavy task completed in ${timeTaken}ms`,
        });
    } catch (error) {
        logger.error("Heavy task failed", {
            error: error.message,
            stack: error.stack,
        });

        res.status(500).json({
            status: "Error",
            error: "Internal Server Error",
        });
    }
});

app.get("/metrics", async (req, res) => {
    res.set("Content-Type", client.register.contentType);
    res.end(await client.register.metrics());
});

/* -------------------- SERVER -------------------- */

app.listen(PORT, () => {
    logger.info(`Server started on port ${PORT}`);
    console.log(`Express Server Started at http://localhost:${PORT}`);
});