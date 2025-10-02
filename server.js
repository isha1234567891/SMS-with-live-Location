// server.js - Complete Twilio SMS Backend with Location Sharing

require('dotenv').config();
const express = require('express');
const twilio = require('twilio');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();

// Load location data from JSON file
let locationData = [];
try {
  const filePath = path.join(__dirname, 'locations.json'); // Change to your file name
  const rawData = fs.readFileSync(filePath, 'utf8');
  locationData = JSON.parse(rawData);
  console.log(`✅ Loaded ${locationData.length} stations from JSON file`);
  if (locationData.length > 0) {
    console.log(`   First station: ${locationData[0].station}`);
  }
} catch (error) {
  console.error('❌ Error loading location data:', error.message);
  console.error('   Make sure locations.json exists in the same folder as server.js');
}

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors()); // Enable CORS for frontend integration

// Initialize Twilio client
const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

// Utility: Basic SMS sending function
async function sendSMS(to, message) {
  try {
    const result = await client.messages.create({
      body: message,
      messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID,
      to: to
    });
    
    console.log('✅ SMS sent successfully:', result.sid);
    return {
      success: true,
      messageSid: result.sid,
      status: result.status
    };
  } catch (error) {
    console.error('❌ Error sending SMS:', error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

// Utility: Send SMS with location
async function sendLocationAlert(to, latitude, longitude, message = '') {
  try {
    // OpenStreetMap link - No API key needed, works everywhere
    const mapLink = `https://maps.google.com/?q=${latitude},${longitude}`;
    
    const alertMessage = message 
      ? `${message}\n\n📍 Live Location: ${mapLink}`
      : `🚨 EMERGENCY ALERT 🚨\n\n📍 Live Location: ${mapLink}`;
    
    const result = await client.messages.create({
      body: alertMessage,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: to
    });
    
    console.log('✅ Location alert sent successfully:', result.sid);
    return {
      success: true,
      messageSid: result.sid,
      status: result.status,
      location: { latitude, longitude }
    };
  } catch (error) {
    console.error('❌ Error sending location alert:', error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

// Utility: Send SMS to multiple contacts with location
async function sendLocationToMultipleContacts(contacts, latitude, longitude, message = '') {
  // OpenStreetMap link - No API key needed, works everywhere
  const mapLink = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=15/${latitude}/${longitude}`;
  
  const alertMessage = message 
    ? `${message}\n\n📍 Live Location: ${mapLink}`
    : `🚨 EMERGENCY ALERT 🚨\n\n📍 Live Location: ${mapLink}`;
  
  const results = [];
  
  for (const contact of contacts) {
    try {
      const result = await client.messages.create({
        body: alertMessage,
        from: process.env.TWILIO_PHONE_NUMBER,
        to: contact
      });
      
      console.log(`✅ Alert sent to ${contact}:`, result.sid);
      results.push({
        contact,
        success: true,
        messageSid: result.sid
      });
    } catch (error) {
      console.error(`❌ Failed to send to ${contact}:`, error.message);
      results.push({
        contact,
        success: false,
        error: error.message
      });
    }
  }
  
  return results;
}

// ============= API ROUTES =============

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    service: 'HerShield - Twilio SMS Service',
    timestamp: new Date().toISOString()
  });
});

// Get all locations from JSON
app.get('/api/locations', (req, res) => {
  res.json({
    success: true,
    count: locationData.length,
    data: locationData
  });
});

// Get locations by risk level
app.get('/api/locations/risk/:risk', (req, res) => {
  const { risk } = req.params;
  const filtered = locationData.filter(loc => loc.risk === risk.toLowerCase());
  
  res.json({
    success: true,
    count: filtered.length,
    risk: risk,
    data: filtered
  });
});

// Get specific location by station name
app.get('/api/locations/station/:name', (req, res) => {
  const { name } = req.params;
  const location = locationData.find(loc => 
    loc.station.toLowerCase() === name.toLowerCase()
  );
  
  if (location) {
    res.json({
      success: true,
      data: location
    });
  } else {
    res.status(404).json({
      success: false,
      error: 'Station not found'
    });
  }
});

// Get specific location by index
app.get('/api/locations/:index', (req, res) => {
  const { index } = req.params;
  const location = locationData[index];
  
  if (location) {
    res.json({
      success: true,
      data: location
    });
  } else {
    res.status(404).json({
      success: false,
      error: 'Location not found'
    });
  }
});

// Send alert using station name from JSON
app.post('/api/send-alert-by-station', async (req, res) => {
  try {
    const { to, stationName, message } = req.body;
    
    if (!to || !stationName) {
      return res.status(400).json({
        success: false,
        error: 'Phone number and stationName are required'
      });
    }
    
    // Find station by name
    const location = locationData.find(loc => 
      loc.station.toLowerCase() === stationName.toLowerCase()
    );
    
    if (!location) {
      return res.status(404).json({
        success: false,
        error: `Station '${stationName}' not found in dataset`
      });
    }
    
    const customMessage = message || 
      `🚨 Alert at ${location.station} Station!\nRisk Level: ${location.risk.toUpperCase()}\nCases: ${location.cases}`;
    
    const result = await sendLocationAlert(to, location.lat, location.lon, customMessage);
    
    if (result.success) {
      return res.json({
        success: true,
        message: 'Emergency alert sent successfully',
        station: location.station,
        risk: location.risk,
        data: result
      });
    } else {
      return res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('Error in /api/send-alert-by-station:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// Send alert using location from JSON file by ID
app.post('/api/send-alert-by-location-id', async (req, res) => {
  try {
    const { to, locationIndex, message } = req.body;
    
    if (!to || locationIndex === undefined) {
      return res.status(400).json({
        success: false,
        error: 'Phone number and locationIndex are required'
      });
    }
    
    // Get location from JSON data by index
    const location = locationData[locationIndex];
    
    if (!location) {
      return res.status(404).json({
        success: false,
        error: 'Location not found in dataset'
      });
    }
    
    const customMessage = message || 
      `🚨 Alert at ${location.station} Station!\nRisk Level: ${location.risk.toUpperCase()}\nCases: ${location.cases}`;
    
    const result = await sendLocationAlert(to, location.lat, location.lon, customMessage);
    
    if (result.success) {
      return res.json({
        success: true,
        message: 'Emergency alert sent successfully',
        station: location.station,
        risk: location.risk,
        data: result
      });
    } else {
      return res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('Error in /api/send-alert-by-location-id:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// Route: Send basic SMS
app.post('/api/send-sms', async (req, res) => {
  try {
    const { to, message } = req.body;
    
    if (!to || !message) {
      return res.status(400).json({
        success: false,
        error: 'Phone number and message are required'
      });
    }
    
    const result = await sendSMS(to, message);
    
    if (result.success) {
      return res.json({
        success: true,
        message: 'SMS sent successfully',
        data: result
      });
    } else {
      return res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('Error in /api/send-sms:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// Route: Send emergency alert with location (single contact)
app.post('/api/send-alert', async (req, res) => {
  try {
    const { to, latitude, longitude, message } = req.body;
    
    if (!to || !latitude || !longitude) {
      return res.status(400).json({
        success: false,
        error: 'Phone number, latitude, and longitude are required'
      });
    }
    
    const result = await sendLocationAlert(to, latitude, longitude, message);
    
    if (result.success) {
      return res.json({
        success: true,
        message: 'Emergency alert sent successfully',
        data: result
      });
    } else {
      return res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('Error in /api/send-alert:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// Route: Send alert to multiple emergency contacts
app.post('/api/send-alert-multiple', async (req, res) => {
  try {
    const { contacts, latitude, longitude, message } = req.body;
    
    if (!contacts || !Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Contacts array is required and must not be empty'
      });
    }
    
    if (!latitude || !longitude) {
      return res.status(400).json({
        success: false,
        error: 'Latitude and longitude are required'
      });
    }
    
    const results = await sendLocationToMultipleContacts(contacts, latitude, longitude, message);
    
    const successCount = results.filter(r => r.success).length;
    const failureCount = results.filter(r => !r.success).length;
    
    return res.json({
      success: true,
      message: `Alerts sent: ${successCount} successful, ${failureCount} failed`,
      summary: {
        total: results.length,
        successful: successCount,
        failed: failureCount
      },
      results: results
    });
  } catch (error) {
    console.error('Error in /api/send-alert-multiple:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// Route: Send OTP
app.post('/api/send-otp', async (req, res) => {
  try {
    const { to } = req.body;
    
    if (!to) {
      return res.status(400).json({
        success: false,
        error: 'Phone number is required'
      });
    }
    
    const otp = Math.floor(100000 + Math.random() * 900000);
    const message = `Your HerShield verification OTP is: ${otp}. Valid for 10 minutes. Do not share this with anyone.`;
    
    const result = await sendSMS(to, message);
    
    if (result.success) {
      return res.json({
        success: true,
        message: 'OTP sent successfully',
        otp: otp, // Store this in database/Redis in production, don't send to client
        data: result
      });
    } else {
      return res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('Error in /api/send-otp:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found'
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Server Error:', err);
  res.status(500).json({
    success: false,
    error: 'Internal server error'
  });
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('\n🚀 HerShield SMS Service Started!');
  console.log(`📡 Server running on http://localhost:${PORT}`);
  console.log(`📱 Twilio Account: ${process.env.TWILIO_ACCOUNT_SID}`);
  console.log(`📞 Phone Number: ${process.env.TWILIO_PHONE_NUMBER}`);
  console.log('\n📋 Available Endpoints:');
  console.log(`   GET  /health - Health check`);
  console.log(`   GET  /api/locations - Get all stations`);
  console.log(`   GET  /api/locations/:index - Get station by index`);
  console.log(`   GET  /api/locations/station/:name - Get station by name`);
  console.log(`   GET  /api/locations/risk/:risk - Get stations by risk level`);
  console.log(`   POST /api/send-sms - Send basic SMS`);
  console.log(`   POST /api/send-alert - Send location alert (manual lat/lon)`);
  console.log(`   POST /api/send-alert-by-location-id - Send alert by index`);
  console.log(`   POST /api/send-alert-by-station - Send alert by station name`);
  console.log(`   POST /api/send-alert-multiple - Send location alert (multiple)`);
  console.log(`   POST /api/send-otp - Send OTP\n`);
});

// Export for testing
module.exports = {
  app,
  sendSMS,
  sendLocationAlert,
  sendLocationToMultipleContacts
};