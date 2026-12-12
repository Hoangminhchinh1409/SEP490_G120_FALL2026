const { it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

// Bộ ghi GPS theo lô chạy nền không được giữ tiến trình sống (nếu không, npm test và script không tự kết thúc).
// Khi chạy thật, server HTTP vẫn giữ tiến trình nên GPS vẫn được ghi định kỳ.
it('nạp hàng đợi nền xong tiến trình vẫn tự thoát', () => {
  const result = spawnSync(process.execPath, ['-e', "require('./jobs/queueAdapter'); console.log('loaded')"], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: 'postgresql://x:x@127.0.0.1:1/x', DIRECT_URL: 'postgresql://x:x@127.0.0.1:1/x' },
    timeout: 15000,
    encoding: 'utf8'
  });
  assert.equal(result.error?.code, undefined, 'tiến trình bị treo, phải dừng cưỡng bức');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /loaded/);
});
