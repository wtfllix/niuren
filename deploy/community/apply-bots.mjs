// SPDX-License-Identifier: AGPL-3.0-or-later
import {cp,readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
export async function applyBots(source) {
  const back=path.join(source,'express-project'),front=path.join(source,'vue3-project/src');
  for(const name of ['bots','bots-runtime','bot-authority','bot-ingress','bot-ingress-runtime'])await cp(path.join(here,name+'.cjs'),path.join(back,'niuren-'+name+'.cjs'));
  await mkdir(path.join(front,'views/admin/bots'),{recursive:true});
  for(const name of ['BotAccounts.vue','BotDrafts.vue','bot-api.js','bot-admin.css'])await cp(path.join(here,'bots-ui',name),path.join(front,'views/admin/bots',name));
  await cp(path.join(here,'bots-ui/OfficialBotBadge.vue'),path.join(front,'components/OfficialBotBadge.vue'));
  async function edit(file,before,after){const text=await readFile(file,'utf8');if(!text.includes(before))throw new Error('Bot patch mismatch: '+file+': '+before.slice(0,75));await writeFile(file,text.replace(before,after))}
  await edit(path.join(back,'app.js'),"app.use('/api/admin', adminRoutes);","app.use('/api/admin', require('./niuren-bots-runtime.cjs').router);\napp.use('/api/admin', adminRoutes);");
  await edit(path.join(back,'app.js'),"allowedHeaders: ['Content-Type', 'Authorization']","allowedHeaders: ['Content-Type', 'Authorization', 'X-Niuren-Timestamp', 'X-Niuren-Nonce']");
  await edit(path.join(back,'app.js'),"app.options('*', cors(corsOptions));  // 显式处理OPTIONS请求","app.options('*', cors(corsOptions));  // 显式处理OPTIONS请求\napp.use('/api/internal', require('./niuren-bot-ingress-runtime.cjs').router);");
  await edit(path.join(back,'app.js'),"app.use('/api/upload', uploadLimiter);","app.use('/api/upload', uploadLimiter);\napp.use('/api/admin/bot-media', uploadLimiter);");
  // No bot account can authenticate even if an old or malicious user_sessions row exists.
  const authFile=path.join(back,'middleware/auth.js');
  let auth=await readFile(authFile,'utf8');
  const userQuery='FROM users WHERE id = ? AND is_active = 1';
  if(auth.split(userQuery).length!==3)throw new Error('Bot authentication anchors changed');
  auth=auth.replaceAll(userQuery,userQuery+' AND NOT EXISTS (SELECT 1 FROM niuren_bot_accounts b WHERE b.user_id=users.id)');
  await writeFile(authFile,auth);
  await edit(path.join(back,'niuren-bridge.cjs'),"      if (!users[0]?.is_active) throw new Error('Community account unavailable');",`      if (!users[0]?.is_active) throw new Error('Community account unavailable');
      const [[botAccount]] = await client.execute('SELECT id FROM niuren_bot_accounts WHERE user_id=? FOR UPDATE',[userId]);
      if (botAccount) throw new Error('Bot accounts cannot use SSO');`);
  // Generic profile and admin editors cannot turn bot records into ordinary login identities.
  const usersFile=path.join(back,'routes/users.js');
  await edit(usersFile,"const { sanitizeContent } = require('../utils/contentSecurity');",`const { sanitizeContent } = require('../utils/contentSecurity');
router.use(async (req,res,next) => {
  if (!['PUT','DELETE'].includes(req.method)) return next();
  let target;
  try { target = decodeURIComponent(req.path.split('/')[1] || ''); } catch { return res.status(400).json({code:400,message:'无效的账号标识'}); }
  if (!target) return next();
  try {
    const [[bot]] = await pool.execute('SELECT b.id FROM niuren_bot_accounts b JOIN users u ON u.id=b.user_id WHERE u.user_id=?',[target]);
    if (bot) return res.status(403).json({code:403,message:'机器人身份只能通过机器人管理维护'});
    next();
  } catch { res.status(503).json({code:503,message:'暂时无法校验账号身份'}); }
});`);
  await edit(path.join(back,'routes/admin.js'),'u.nickname, u.avatar as user_avatar, COALESCE', 'u.nickname, u.avatar as user_avatar, u.user_id AS author_account, u.id AS author_auto_id, u.verified, EXISTS(SELECT 1 FROM niuren_bot_accounts nb WHERE nb.user_id=u.id) AS official_bot, COALESCE');
  // Identity fields are derived exclusively from the registry, including retired historical bots.
  for(const name of ['posts','users','search','comments','notifications']){
    const file=path.join(back,'routes',name+'.js');let text=await readFile(file,'utf8');
    text=text.replaceAll('u.nickname,','u.nickname, EXISTS(SELECT 1 FROM niuren_bot_accounts nb WHERE nb.user_id=u.id) AS official_bot,');
    await writeFile(file,text);
  }
  const routerFile=path.join(front,'router/index.js');
  await edit(routerFile,"import AdminLayout from '@/views/admin/AdminLayout.vue'",`import AdminLayout from '@/views/admin/AdminLayout.vue'
import BotAccounts from '@/views/admin/bots/BotAccounts.vue'
import BotDrafts from '@/views/admin/bots/BotDrafts.vue'
`);
  await edit(routerFile,"          path: 'admins',",`          path: 'bots', name:'admin_bots', component:BotAccounts
        },
        { path:'bot-drafts', name:'admin_bot_drafts', component:BotDrafts },
        {
          path: 'admins',`);
  const layout=path.join(front,'views/admin/AdminLayout.vue');
  await edit(layout,'        </nav>',`          <section v-if="botAccess" class="bot-nav-group"><h3>机器人管理</h3>
            <router-link v-for="item in botMenuItems" :key="item.path" :to="item.path" class="nav-item" :class="{active:$route.path===item.path}" :title="item.title"><SvgIcon :name="item.icon" class="nav-icon" /><span class="nav-text">{{item.title}}</span></router-link>
          </section>
        </nav>`);
  await edit(layout,'                <div class="mobile-menu-divider"></div>',`                <template v-if="botAccess"><div class="mobile-menu-divider">机器人管理</div><DropdownItem v-for="item in botMenuItems" :key="item.path" @click="()=>$router.push(item.path)"><SvgIcon :name="item.icon" class="mobile-menu-icon" /><span class="mobile-menu-text">{{item.title}}</span></DropdownItem></template>
                <div class="mobile-menu-divider"></div>`);
  await edit(layout,'// 当前页面标题',`const botAccess = computed(() => adminStore.admin?.username?.startsWith('niu_sso_'))
const botMenuItems = [
  {path:'/admin/bots',title:'机器人账号',icon:'admin'},
  {path:'/admin/bot-drafts',title:'内容草稿',icon:'post'}
]
// 当前页面标题`);
  await edit(layout,'menuItems.find(item => item.path === route.path)','[...menuItems,...botMenuItems].find(item => item.path === route.path)');
  await edit(layout,"    '/admin/monitor':", "    '/admin/bots':'管理官方机器人账号、自动生成与发布记录',\n    '/admin/bot-drafts':'编辑、审核与发布机器人图文',\n    '/admin/monitor':");
  await edit(layout,"const noFilterRoutes = ['/admin/monitor']", "const noFilterRoutes = ['/admin/monitor','/admin/bots','/admin/bot-drafts']");
  await edit(layout,"import { useScrollLock }", "import './bots/bot-admin.css'\nimport { useScrollLock }");
  const table=path.join(front,'views/admin/components/CrudTable.vue');
  await edit(table,'<button @click="toggleBatchMode" class="btn btn-danger">','<button v-if="allowBatchDelete" @click="toggleBatchMode" class="btn btn-danger">');
  await edit(table,'  showCreateButton: {', '  allowBatchDelete: {type:Boolean,default:true},\n  showCreateButton: {');
  // Preserve the trusted server field through the existing post transformer.
  await edit(path.join(front,'api/posts.js'),'    verified: backendPost.verified || 0,','    official_bot: backendPost.official_bot || 0,\n    verified: backendPost.verified || 0,');
  for(const rel of ['components/WaterfallFlow.vue','components/DetailCard.vue','components/UserInfoCard.vue','views/user/UserProfile.vue']) {
    const file=path.join(front,rel);let text=await readFile(file,'utf8');
    text=text.replace('<script setup>',"<script setup>\nimport OfficialBotBadge from '@/components/OfficialBotBadge.vue'");
    if(rel.includes('WaterfallFlow'))text=text.replace('{{ item.author }}</div>', '{{ item.author }}<OfficialBotBadge :official="item.official_bot" /></div>');
    if(rel.includes('DetailCard')){
      text=text.replace('verified: props.item.verified ||', 'official_bot: props.item.official_bot || 0,\n    verified: props.item.verified ||');
      text=text.replace('<VerifiedBadge :verified="authorData.verified"', '<OfficialBotBadge :official="authorData.official_bot" /><VerifiedBadge v-if="!authorData.official_bot" :verified="authorData.verified"');
    }
    if(rel.includes('UserInfoCard'))text=text.replace('<VerifiedBadge :verified="userInfo.verified"', '<OfficialBotBadge :official="userInfo.official_bot" /><VerifiedBadge v-if="!userInfo.official_bot" :verified="userInfo.verified"');
    if(rel.includes('UserProfile'))text=text.replace('<VerifiedBadge :verified="userInfo?.verified"', '<OfficialBotBadge :official="userInfo?.official_bot" /><VerifiedBadge v-if="!userInfo?.official_bot" :verified="userInfo?.verified"');
    await writeFile(file,text);
  }
}
