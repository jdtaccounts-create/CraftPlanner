import { createApp } from 'vue'
import { Quasar, Notify } from 'quasar'
import 'quasar/dist/quasar.css'
import '@quasar/extras/roboto-font/roboto-font.css'
import '@quasar/extras/material-icons/material-icons.css'
import '@dofus-companion/ui/styles.css'
import './style.css'
import App from './App.vue'

createApp(App)
  .use(Quasar, {
    plugins: {
      Notify,
    },
  })
  .mount('#app')
