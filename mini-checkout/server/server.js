const { open } = require('./db');
require('./app')(open()).listen(3000, () => console.log('API on http://localhost:3000'));
