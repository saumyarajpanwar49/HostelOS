const session = require('express-session');

/**
 * Lightweight PostgreSQL-backed express-session Store using node-postgres (pg).
 */
class PgSessionStore extends session.Store {
  constructor(options = {}) {
    super();
    this.pool = options.pool;
    this.tableName = options.tableName || 'user_sessions';
    this.ttlMs = options.ttlMs || 3600000;
    this.pruneIntervalMs = options.pruneIntervalMs || 15 * 60 * 1000;

    this._pruneTimer = setInterval(() => {
      this.pruneExpired().catch(() => {});
    }, this.pruneIntervalMs);
    if (this._pruneTimer.unref) {
      this._pruneTimer.unref();
    }
  }

  async pruneExpired() {
    await this.pool.query(`DELETE FROM ${this.tableName} WHERE expire <= NOW()`);
  }

  _getExpireDate(sess) {
    if (sess && sess.cookie && sess.cookie.expires) {
      return new Date(sess.cookie.expires);
    }
    const maxAge = sess && sess.cookie && typeof sess.cookie.maxAge === 'number'
      ? sess.cookie.maxAge
      : this.ttlMs;
    return new Date(Date.now() + maxAge);
  }

  get(sid, callback) {
    this.pool
      .query(`SELECT sess FROM ${this.tableName} WHERE sid = $1 AND expire > NOW()`, [sid])
      .then((res) => {
        if (!res.rows.length) return callback(null, null);
        return callback(null, res.rows[0].sess);
      })
      .catch((err) => callback(err));
  }

  set(sid, sess, callback = () => {}) {
    const expire = this._getExpireDate(sess);
    this.pool
      .query(
        `INSERT INTO ${this.tableName} (sid, sess, expire)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (sid) DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire`,
        [sid, JSON.stringify(sess), expire]
      )
      .then(() => callback(null))
      .catch((err) => callback(err));
  }

  destroy(sid, callback = () => {}) {
    this.pool
      .query(`DELETE FROM ${this.tableName} WHERE sid = $1`, [sid])
      .then(() => callback(null))
      .catch((err) => callback(err));
  }

  touch(sid, sess, callback = () => {}) {
    const expire = this._getExpireDate(sess);
    this.pool
      .query(`UPDATE ${this.tableName} SET expire = $2 WHERE sid = $1`, [sid, expire])
      .then(() => callback(null))
      .catch((err) => callback(err));
  }
}

module.exports = PgSessionStore;

