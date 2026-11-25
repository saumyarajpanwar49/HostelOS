const fs = require('fs');
const path = require('path');

const rootDir = process.cwd();
const frontendDir = path.join(rootDir, 'frontend');
const jsDir = path.join(frontendDir, 'js');

console.log('Project root:', rootDir);

// 1. Verify Frontend JS files syntax
console.log('\n--- 1. Testing Frontend JavaScript Syntax ---');
const jsFiles = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'));
for (const file of jsFiles) {
  try {
    const code = fs.readFileSync(path.join(jsDir, file), 'utf8');
    new Function(code);
    console.log('  [PASS] frontend/js/' + file);
  } catch (err) {
    console.error('  [FAIL] frontend/js/' + file + ':', err.message);
    process.exit(1);
  }
}

// 2. Verify HTML references in frontend/
console.log('\n--- 2. Validating Frontend HTML Pages & Internal References ---');
const htmlFiles = fs.readdirSync(frontendDir).filter((f) => f.endsWith('.html'));
for (const htmlFile of htmlFiles) {
  const content = fs.readFileSync(path.join(frontendDir, htmlFile), 'utf8');
  console.log('Checking: frontend/' + htmlFile);

  const cssMatches = Array.from(content.matchAll(/href=["']([^"']+\.css)["']/g));
  for (const m of cssMatches) {
    const cssPath = path.join(frontendDir, m[1]);
    if (!fs.existsSync(cssPath)) {
      console.error('  [MISSING CSS] ' + m[1] + ' in ' + htmlFile);
      process.exit(1);
    }
  }

  const jsMatches = Array.from(content.matchAll(/src=["']([^"']+\.js)["']/g));
  for (const m of jsMatches) {
    const jsPath = path.join(frontendDir, m[1]);
    if (!fs.existsSync(jsPath)) {
      console.error('  [MISSING JS] ' + m[1] + ' in ' + htmlFile);
      process.exit(1);
    }
  }

  const hrefMatches = Array.from(content.matchAll(/href=["']([a-zA-Z0-9_\-]+\.html)["']/g));
  for (const m of hrefMatches) {
    const pagePath = path.join(frontendDir, m[1]);
    if (!fs.existsSync(pagePath)) {
      console.error('  [MISSING LINK] ' + m[1] + ' in ' + htmlFile);
      process.exit(1);
    }
  }
}

console.log('\n========================================');
console.log('FRONTEND STRUCTURE & SYNTAX VERIFIED!');
console.log('Run `cd backend && npm test` for full PostgreSQL & API integration tests.');
console.log('========================================');
