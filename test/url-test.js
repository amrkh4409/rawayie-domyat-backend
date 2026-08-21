const url = require('url');
const http = require('http');
const https = require('https');

const target = process.argv[2] || 'http://localhost:3000';
const parsed = new url.URL(target);

const client = parsed.protocol === 'https:' ? https : http;

const req = client.get(target, (res) => {
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    console.log('Headers:', JSON.stringify(res.headers, null, 2));
    console.log('Body length:', data.length);
    console.log('Body preview:', data.substring(0, 500));
  });
});

req.on('error', (e) => {
  console.error('Request failed:', e.message);
});
