import { createApp } from 'vue'
import Antd from 'ant-design-vue'
import { notification } from 'ant-design-vue'
import 'ant-design-vue/dist/reset.css'
import './style.css'
import App from './App.vue'

notification.config({ placement: 'bottomLeft' })
document.title = 'Audio Comparer'
createApp(App).use(Antd).mount('#app')
