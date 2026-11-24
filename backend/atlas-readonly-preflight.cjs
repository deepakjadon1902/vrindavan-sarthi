const { MongoClient } = require("mongodb");

async function main() {
  const uri = process.env.PHASE_2_1_MONGO_URI;
  const expectedHost = process.env.PHASE_2_1_TEST_HOST;
  const expectedDb = "VrindavanSarthi";

  if (!uri || !expectedHost) {
    throw new Error("Required test connection variables are missing.");
  }

  const parsed = new URL(uri);
  const actualDb = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));

  if (parsed.protocol !== "mongodb+srv:") {
    throw new Error("Expected a MongoDB Atlas SRV connection URI.");
  }

  if (parsed.hostname.toLowerCase() !== expectedHost.toLowerCase()) {
    throw new Error("URI hostname does not match the approved test hostname.");
  }

  if (!parsed.hostname.endsWith(".mongodb.net")) {
    throw new Error("Hostname is not an Atlas mongodb.net hostname.");
  }

  if (actualDb !== expectedDb) {
    throw new Error("URI database path must be vrindavan_sarthi_test.");
  }

  const client = new MongoClient(uri, {
    tls: true,
    serverSelectionTimeoutMS: 10000
  });

  try {
    await client.connect();
    await client.db(expectedDb).command({ ping: 1 });
    console.log("PASS: Read-only Atlas ping succeeded.");
    console.log("Database target: " + expectedDb);
    console.log("Host validation: PASS");
    console.log("TLS: enabled");
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error("PREFLIGHT BLOCKED:", error.message);
  process.exitCode = 1;
});

