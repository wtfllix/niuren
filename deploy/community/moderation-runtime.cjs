// SPDX-License-Identifier: AGPL-3.0-or-later
const { pool } = require('./config/config');
module.exports = require('./niuren-moderation.cjs').createModeration({ pool, beforePublish: require('./niuren-bot-authority.cjs').botAuthority.beforePublish, recordEvent: require('./publication.cjs').event,
  mentions: require('./utils/mentionParser'), notifications: require('./utils/notificationHelper') });
