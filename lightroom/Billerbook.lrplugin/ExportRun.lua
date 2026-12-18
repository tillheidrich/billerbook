-- Renders photos of a Billerbook project as full-resolution JPEGs (with all Lightroom edits) into the
-- project's export folder. Used by the menu item (Export.lua) and by requests from Billerbook (Init.lua).
-- Only photos that are new or edited since their last export are rendered again.
-- Writes files only; the catalog is not changed.
local LrApplication = import 'LrApplication'
local LrExportSession = import 'LrExportSession'
local LrFileUtils = import 'LrFileUtils'
local LrFunctionContext = import 'LrFunctionContext'
local LrHttp = import 'LrHttp'
local LrPathUtils = import 'LrPathUtils'
local LrProgressScope = import 'LrProgressScope'
local LrTasks = import 'LrTasks'
local LrLogger = import 'LrLogger'
local Sync = require 'Sync'

local log = LrLogger('Billerbook')
log:enable('logfile')

local M = {}

local function baseName(photo)
  local name = photo:getFormattedMetadata('fileName') or ''
  return (string.gsub(name, '%.[^%.]*$', ''))
end

function M.photos(ids)
  local catalog, out, seen = LrApplication.activeCatalog(), {}, {}
  for _, uuid in ipairs(ids) do
    if not seen[uuid] then
      seen[uuid] = true
      local ph = catalog:findPhotoByUuid(uuid)
      if ph then out[#out + 1] = ph end
    end
  end
  return out
end

-- Skip a photo whose JPEG exists and is newer than its last edit in Lightroom.
local function needsExport(photo, folder)
  local file = LrPathUtils.child(folder, baseName(photo) .. '.jpg')
  if not LrFileUtils.exists(file) then return true end
  local attrs = LrFileUtils.fileAttributes(file) or {}
  local fileTime = attrs.fileModificationDate
  local editTime = photo:getRawMetadata('lastEditTime')
  if not fileTime or not editTime then return true end
  return editTime > fileTime
end

-- size: long side in pixels, 0 = full size
local function exportSettings(folder, size)
  return {
    LR_export_destinationType = 'specificFolder',
    LR_export_destinationPathPrefix = folder,
    LR_export_useSubfolder = false,
    LR_collisionHandling = 'overwrite',
    LR_reimportExportedPhoto = false,
    LR_renamingTokensOn = false,
    LR_extensionCase = 'lowercase',
    LR_format = 'JPEG',
    LR_jpeg_quality = 0.95,
    LR_jpeg_useLimitSize = false,
    LR_export_colorSpace = 'sRGB',
    LR_export_bitDepth = 8,
    LR_size_doConstrain = size > 0, -- Billerbook asks for the pixels the page needs and scales to the book's resolution
    LR_size_doNotEnlarge = true,
    LR_size_resizeType = 'longEdge',
    LR_size_maxWidth = size > 0 and size or 9999,
    LR_size_maxHeight = size > 0 and size or 9999,
    LR_size_units = 'pixels',
    LR_size_resolution = 300,
    LR_size_resolutionUnits = 'inch',
    LR_outputSharpeningOn = false, -- Billerbook sharpens for the print size itself
    LR_minimizeEmbeddedMetadata = false, -- keeps captions and capture time
    LR_removeLocationMetadata = false,
    LR_metadata_keywordOptions = 'lightroomHierarchical',
    LR_useWatermark = false,
    LR_includeVideoFiles = false,
  }
end

local function post(path, body)
  LrHttp.post('http://127.0.0.1:' .. Sync.port() .. path, body, { { field = 'Content-Type', value = 'application/json' } }, 'POST', 5)
end

function M.notify(projectId)
  post('/api/lightroom/exported', '{"project":"' .. string.gsub(projectId, '[^%w_-]', '') .. '"}')
end

-- Renders what is missing or outdated. opts.sizes / opts.again: per photo uuid (see /api/lightroom/requests.txt).
-- report(done, total, failed) is called while it runs. Only one run at a time: two exports writing the
-- same files make Lightroom report "unknown error".
-- Returns { total, rendered, failed = { "file: reason" }, canceled }.
function M.run(project, photos, report, opts)
  report = report or function() end
  opts = opts or {}
  local waited = 0
  while _G.BillerbookExporting and waited < 3600 do LrTasks.sleep(1); waited = waited + 1 end
  _G.BillerbookExporting = true
  local ok, result = LrTasks.pcall(function()
    LrFileUtils.createAllDirectories(project.folder)
    local groups, order, count = {}, {}, 0
    for _, ph in ipairs(photos) do
      local uuid = ph:getRawMetadata('uuid')
      if not ph:getRawMetadata('isVideo') and ((opts.again and opts.again[uuid]) or needsExport(ph, project.folder)) then
        local size = opts.sizes and opts.sizes[uuid] or 0
        if not groups[size] then groups[size] = {}; order[#order + 1] = size end
        groups[size][#groups[size] + 1] = ph
        count = count + 1
      end
    end
    table.sort(order)
    local res = { total = #photos, todo = count, rendered = 0, failed = {}, canceled = false }
    if count == 0 then return res end
    LrFunctionContext.callWithContext('billerbookExport', function(context)
      local progress = LrProgressScope { title = LOC('$$$/Billerbook/Export/Progress=Billerbook: exporting ^1 photos', count), functionContext = context }
      progress:setCancelable(true)
      local n = 0
      for _, size in ipairs(order) do
        if res.canceled then break end
        local session = LrExportSession { photosToExport = groups[size], exportSettings = exportSettings(project.folder, size) }
        for _, rendition in session:renditions { stopIfCanceled = true } do
          local done, msg = rendition:waitForRender()
          if done then res.rendered = res.rendered + 1
          else res.failed[#res.failed + 1] = (rendition.photo:getFormattedMetadata('fileName') or '?') .. ': ' .. tostring(msg) end
          n = n + 1
          progress:setPortionComplete(n, count)
          LrTasks.pcall(report, n, count, #res.failed)
          -- Let the editor pick up exports in batches while the rest renders.
          if n % 50 == 0 then LrTasks.pcall(M.notify, project.id) end
          if progress:isCanceled() then res.canceled = true; break end
        end
      end
      progress:done()
    end)
    return res
  end)
  _G.BillerbookExporting = nil
  if not ok then error(result, 0) end
  LrTasks.pcall(M.notify, project.id)
  log:info('exported ' .. result.rendered .. ' of ' .. result.todo .. ' to ' .. project.folder)
  return result
end

-- A print-file request from Billerbook (button or MCP): fetch the next one, render it, report back.
function M.serveRequests()
  local text = LrHttp.get('http://127.0.0.1:' .. Sync.port() .. '/api/lightroom/requests.txt', nil, 4)
  if type(text) ~= 'string' then return false end
  local id, projectId, folder = string.match(text, '^X\t([%w_-]+)\t([%w_-]+)\t([^\r\n]+)')
  if not id then return false end
  local ids, opts = {}, { sizes = {}, again = {} }
  for uuid, size, again in string.gmatch(text, '\nI\t([%w-]+)\t(%d+)\t([01])') do
    ids[#ids + 1] = uuid; opts.sizes[uuid] = tonumber(size); opts.again[uuid] = again == '1'
  end
  local function status(state, done, total, failed, message)
    post('/api/lightroom/request-status', string.format('{"id":"%s","state":"%s","done":%d,"total":%d,"failed":%d,"message":"%s"}',
      id, state, done or 0, total or 0, failed or 0, (string.gsub(string.gsub(message or '', '[%c"\\]', ' '), '^(.-)$', function(s) return string.sub(s, 1, 400) end))))
  end
  LrTasks.pcall(status, 'running', 0, #ids)
  local photos = M.photos(ids)
  if #photos == 0 then LrTasks.pcall(status, 'error', 0, #ids, 0, 'These photos are not in the catalog that is open in Lightroom.'); return true end
  local ok, r = LrTasks.pcall(M.run, { id = projectId, folder = folder }, photos, function(n, total, failed) status('running', n, total, failed) end, opts)
  if ok then LrTasks.pcall(status, r.canceled and 'canceled' or 'done', r.rendered, r.total, #r.failed, table.concat(r.failed, '; ', 1, math.min(#r.failed, 5)))
  else LrTasks.pcall(status, 'error', 0, #ids, 0, tostring(r)) end
  return true
end

return M
