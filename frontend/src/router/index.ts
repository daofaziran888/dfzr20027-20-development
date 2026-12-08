import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import TransferWorkbenchView from '@/views/TransferWorkbenchView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/transfer', name: 'transfer', component: TransferWorkbenchView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
