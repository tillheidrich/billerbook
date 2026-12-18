-- Background sync: every 20 seconds, if Billerbook runs and something changed, update the collections.
local LrTasks = import 'LrTasks'
local LrPrefs = import 'LrPrefs'
local Sync = require 'Sync'
local ExportRun = require 'ExportRun'

local prefs = LrPrefs.prefsForPlugin()
if prefs.autoSync == nil then prefs.autoSync = true end
if prefs.missingCollections == nil then prefs.missingCollections = true end

_G.BillerbookRunning = true
local failedHash, failedAt = nil, 0
LrTasks.startAsyncTask(function()
  LrTasks.sleep(10)
  while _G.BillerbookRunning do
    if prefs.autoSync then
      local ok, data = LrTasks.pcall(Sync.fetch)
      -- After an error, wait ten minutes before trying the same state again.
      local wait = data and data.hash == failedHash and os.time() - failedAt < 600
      if ok and data and data.hash and data.hash ~= prefs.lastHash and not wait then
        if not LrTasks.pcall(Sync.run, data) then failedHash, failedAt = data.hash, os.time() end
      end
    end
    LrTasks.sleep(20)
  end
end)

-- Print files requested in Billerbook (button in the export window, or an assistant over MCP).
LrTasks.startAsyncTask(function()
  LrTasks.sleep(10)
  while _G.BillerbookRunning do
    local ok, busy = LrTasks.pcall(ExportRun.serveRequests)
    LrTasks.sleep(ok and busy and 1 or 5)
  end
end)
