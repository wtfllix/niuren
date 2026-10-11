<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import { getMapMenu } from '@/libs/mapsParams';

const route = useRoute();
const router = useRouter();
const maps = getMapMenu();

// Highlighting stays keyed on the English route key, never the display name.
const isActive = (key: string) => route.path === `/${key}`;
</script>

<template>
  <header class="navbar">
    <button type="button" class="navbar__logo" aria-label="返回测距工具首页" @click="router.push('/')">
      <span class="navbar__logo-brand">PUBG 测距工具</span>
      <span class="navbar__logo-sub">RANGEFINDER</span>
    </button>

    <nav class="navbar__menu" aria-label="选择地图">
      <button
        v-for="map in maps"
        :key="map.key"
        type="button"
        class="navbar__btn"
        :class="{ active: isActive(map.key) }"
        :aria-current="isActive(map.key) ? 'page' : undefined"
        :title="`${map.displayName} ${map.englishName}`"
        @click="router.push(`/${map.key}`)"
      >
        <span class="navbar_text">{{ map.displayName }}</span>
        <span class="navbar__en">{{ map.englishName }}</span>
      </button>
    </nav>

    <div class="navbar__cr">
      <a class="navbar__back" href="/pubg">← 返回地图工具</a>
      <a class="navbar__credit" href="https://github.com/m208/rangefinder" target="_blank" rel="noopener noreferrer">© m208 2023</a>
    </div>
  </header>
</template>

<style scoped>
.navbar {
  height: 50px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 0 16px;
  color: #fffaf0;
  background: #20363d;
  box-shadow: 0 4px 8px rgb(0 0 0 / 45%);
  z-index: 2;
}
.navbar__logo {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  padding: 0;
  color: inherit;
  background: none;
  border: 0;
  font: inherit;
  line-height: 1.1;
  cursor: pointer;
}
.navbar__logo-brand { font-size: 15px; font-weight: 700; }
.navbar__logo-sub { color: #7dd9ce; font-size: 9px; font-weight: 800; letter-spacing: .16em; }
.navbar__logo:hover .navbar__logo-brand { color: #f4d978; }
.navbar__menu {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}
.navbar__menu::-webkit-scrollbar { display: none; }
.navbar__btn {
  flex: none;
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 6px 10px;
  color: #c8d7d9;
  background: none;
  border: 1px solid transparent;
  border-radius: 7px;
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition: color 160ms ease, background-color 160ms ease, border-color 160ms ease;
}
.navbar_text { font-size: 14px; font-weight: 600; }
.navbar__en { font-size: 9px; font-weight: 700; letter-spacing: .06em; opacity: .6; }
.navbar__btn:hover { color: #fffaf0; background: #ffffff14; border-color: #ffffff26; }
.navbar__btn.active { color: #20363d; background: #f4d978; border-color: #f4d978; }
.navbar__btn.active .navbar__en { opacity: .75; }
.navbar__btn:focus-visible,
.navbar__logo:focus-visible,
.navbar__back:focus-visible,
.navbar__credit:focus-visible { outline: 2px solid #f4d978; outline-offset: 2px; }
.navbar__cr {
  flex: none;
  display: flex;
  align-items: center;
  gap: 14px;
}
.navbar__back { color: #c8d7d9; font-size: 12px; text-decoration: none; white-space: nowrap; }
.navbar__back:hover { color: #f4d978; }
.navbar__credit { color: #a5babf; font-size: 11px; text-decoration: none; white-space: nowrap; }
.navbar__credit:hover { color: #f4d978; }

@media (max-width: 900px) {
  .navbar { gap: 10px; padding: 0 10px; }
  .navbar__logo-sub, .navbar__en, .navbar__credit { display: none; }
  .navbar__logo-brand { font-size: 13px; }
  .navbar__btn { padding: 6px 8px; }
  .navbar_text { font-size: 13px; }
}
</style>
