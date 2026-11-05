/* SPDX-License-Identifier: AGPL-3.0-or-later */
let lockCount = 0

function setLocked(locked) {
  const body = document.querySelector('.content-body')
  if (!body) return
  body.classList.toggle('admin-scroll-locked', locked)
}

export function lockAdminScroll() {
  lockCount += 1
  if (lockCount === 1) setLocked(true)
}

export function unlockAdminScroll() {
  if (lockCount === 0) return
  lockCount -= 1
  if (lockCount === 0) setLocked(false)
}
