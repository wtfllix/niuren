// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useAuthStore = defineStore('auth', () => {
  const showAuthModal = ref(false)
  const initialMode = ref('login')
  const login = () => window.location.assign('/api/niuren/start')
  return { showAuthModal, initialMode, openLoginModal: login, openRegisterModal: login, closeAuthModal: () => { showAuthModal.value = false } }
})
