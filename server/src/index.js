require('dotenv').config();
const express = require('express');
const cors = require('cors');
const integrationRoutes = require('./routes/integrations');

const app = express();
const PORT = process.env.PORT || 4000;

const webhookRoutes = require('./routes/webhooks');
const metricsRoutes = require('./routes/metrics');

app.use(cors());

// Webhook routes need raw body, so we mount them before JSON parser
app.use('/api/webhooks', webhookRoutes);

app.use(express.json());

app.use('/api/integrations', integrationRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/transactions', require('./routes/transactions'));

app.get('/', (req, res) => {
  res.send('Indiecator API is running');
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
