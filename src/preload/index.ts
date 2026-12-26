import { contextBridge } from 'electron'
import api from './api'
import { isSteamDeck, isSteamDeckGameMode } from 'backend/constants/environment'

contextBridge.exposeInMainWorld('api', api)
contextBridge.exposeInMainWorld('isSteamDeckGameMode', isSteamDeckGameMode)
contextBridge.exposeInMainWorld('isSteamDeck', isSteamDeck)
contextBridge.exposeInMainWorld('platform', process.platform)
