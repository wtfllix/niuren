// SPDX-License-Identifier: AGPL-3.0-or-later
const { pool } = require('./config/config');
module.exports = require('./niuren-moderation.cjs').createModeration({ pool,
  mentions: require('./utils/mentionParser'), notifications: require('./utils/notificationHelper') });
