const express = require("express");

const app = express();

app.post("/api/reports/create", (_request, response) => {
  response.json({ ok: true });
});

app.listen(3000);
