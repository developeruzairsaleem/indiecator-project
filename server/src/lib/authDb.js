function isDatabaseUnavailable(error) {
  if (!error) return false;

  if (error.code === "P1001" || error.code === "P1017" || error.code === "P2024") {
    return true;
  }

  const message = String(error.message || "");
  return (
    message.includes("Can't reach database server") ||
    message.includes("Server has closed the connection") ||
    message.includes("Timed out fetching a new connection from the connection pool")
  );
}

function handleAuthDatabaseError(res, context, error) {
  if (isDatabaseUnavailable(error)) {
    console.error(`[${context}] Database unavailable during auth:`, error.message);
    return res.status(503).json({
      error: "Database temporarily unavailable",
      code: "database_unavailable",
    });
  }

  console.error(`[${context}] Failed to load user during auth:`, error);
  return res.status(500).json({
    error: "Failed to load authenticated user",
  });
}

module.exports = {
  isDatabaseUnavailable,
  handleAuthDatabaseError,
};
