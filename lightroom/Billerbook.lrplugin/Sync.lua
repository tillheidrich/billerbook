-- Reads which photos Billerbook uses and mirrors that into collections:
--   Billerbook › <project> › <edition>             photos placed in that edition
--   Billerbook › <project> › <edition> – missing   photos from the project's Lightroom
--                                                   collections that are not in the edition yet
-- Editions without any photo get no collection.
-- Billerbook only reads the catalog; this plug-in is the only part that writes, and only these collections.
-- Export.lua additionally writes full-resolution JPEGs into the project's export folder (never into the catalog).
local LrApplication = import 'LrApplication'
local LrHttp = import 'LrHttp'
local LrPathUtils = import 'LrPathUtils'
local LrFileUtils = import 'LrFileUtils'
local LrPrefs = import 'LrPrefs'
local LrLogger = import 'LrLogger'
local LrTasks = import 'LrTasks'

local log = LrLogger('Billerbook')
log:enable('logfile')

local Sync = {}

local function dataDir()
  local home = LrPathUtils.getStandardFilePath('home')
  if WIN_ENV then
    return LrPathUtils.child(LrPathUtils.getStandardFilePath('appData'), 'Billerbook')
  end
  return LrPathUtils.child(LrPathUtils.child(LrPathUtils.child(home, 'Library'), 'Application Support'), 'Billerbook')
end

-- Port of the running Billerbook app (written to server.json when it starts).
function Sync.port()
  local prefs = LrPrefs.prefsForPlugin()
  if prefs.port and tonumber(prefs.port) then return tonumber(prefs.port) end
  local f = LrPathUtils.child(dataDir(), 'server.json')
  if LrFileUtils.exists(f) then
    local txt = LrFileUtils.readFile(f) or ''
    local p = string.match(txt, '"port"%s*:%s*(%d+)')
    if p then return tonumber(p) end
  end
  return 4580
end

function Sync.fetch()
  local body, headers = LrHttp.get('http://127.0.0.1:' .. Sync.port() .. '/api/lightroom/usage.txt', nil, 5)
  if not body or (headers and headers.status and headers.status ~= 200) then
    return nil, 'Billerbook is not running. Open the Billerbook app and try again.'
  end
  local hash, editions, projects, cur, proj = nil, {}, {}, nil, nil
  for line in string.gmatch(body, '[^\n]+') do
    local kind, a, b, c = string.match(line, '^(%a)\t([^\t]*)\t?([^\t]*)\t?([^\t]*)$')
    if kind == 'H' then hash = a
    elseif kind == 'P' then proj = { id = a, name = b, folder = c, editions = {} }; projects[#projects + 1] = proj
    elseif kind == 'E' then
      cur = { project = a, edition = b, id = c, ids = {}, files = {}, missing = {} }; editions[#editions + 1] = cur
      if proj and proj.name == a then proj.editions[#proj.editions + 1] = cur end
    elseif cur and kind == 'I' then cur.ids[#cur.ids + 1] = a
    elseif cur and kind == 'F' then cur.files[#cur.files + 1] = a
    elseif cur and kind == 'M' then cur.missing[#cur.missing + 1] = a
    end
  end
  return { hash = hash, editions = editions, projects = projects }
end

local function photosFor(catalog, uuids, files)
  local out, seen = {}, {}
  for _, id in ipairs(uuids or {}) do
    local ph = catalog:findPhotoByUuid(id)
    if ph and not seen[ph] then seen[ph] = true; out[#out + 1] = ph end
  end
  for _, path in ipairs(files or {}) do
    local ph = catalog:findPhotoByPath(path)
    if ph and not seen[ph] then seen[ph] = true; out[#out + 1] = ph end
  end
  return out
end

-- One short write to the catalog. Errors inside are raised here: Lightroom itself would only show
-- its "internal error" window and let the plug-in carry on as if everything had worked.
local function write(catalog, title, fn)
  local ok, err = true, nil
  local status = catalog:withWriteAccessDo(title, function()
    ok, err = LrTasks.pcall(fn)
  end, { timeout = 30 })
  if not ok then error(err, 0) end
  if status == 'aborted' then error('Lightroom is busy, the catalog could not be changed.', 0) end
end

local function childNamed(list, name)
  for _, c in ipairs(list or {}) do if c:getName() == name then return c end end
  return nil
end

-- A collection (set) created in one write may not be usable as a parent or be found again within that
-- same write: createCollection then returns nil. So: look first, create in a write of its own, look again.
local function ensure(catalog, parent, name, isSet)
  local function find()
    local from = parent or catalog
    if isSet then return childNamed(from:getChildCollectionSets(), name) end
    return childNamed(from:getChildCollections(), name)
  end
  local found = find()
  if found then return found end
  write(catalog, 'Billerbook: create ' .. name, function()
    if isSet then catalog:createCollectionSet(name, parent, true) else catalog:createCollection(name, parent, true) end
  end)
  found = find()
  if not found then error('Lightroom did not create the collection "' .. name .. '".', 0) end
  return found
end

-- Writes only when the photos differ, so an unchanged book does not touch the catalog.
local function fill(catalog, coll, photos)
  local now, want = {}, {}
  local same = true
  for _, ph in ipairs(photos) do want[ph.localIdentifier] = true end
  local old = coll:getPhotos()
  for _, ph in ipairs(old) do now[ph.localIdentifier] = true; if not want[ph.localIdentifier] then same = false end end
  if same and #old == #photos then return false end
  local add, drop = {}, {}
  for _, ph in ipairs(photos) do if not now[ph.localIdentifier] then add[#add + 1] = ph end end
  for _, ph in ipairs(old) do if not want[ph.localIdentifier] then drop[#drop + 1] = ph end end
  write(catalog, 'Billerbook: update book collection', function()
    if #drop > 0 then coll:removePhotos(drop) end
    if #add > 0 then coll:addPhotos(add) end
  end)
  return true
end

local function syncEdition(catalog, root, e, name, withMissing)
  local setName = e.project ~= '' and e.project or 'Photo book'
  local missName = name .. ' – missing'
  -- Look photos up before any write: these calls may yield.
  local photos = photosFor(catalog, e.ids, e.files)
  local missing = (withMissing and #photos > 0) and photosFor(catalog, e.missing, nil) or {}
  local set = childNamed(root:getChildCollectionSets(), setName)
  if not set then
    if #photos == 0 then return 0 end
    set = ensure(catalog, root, setName, true)
  end
  -- An edition without photos gets no collection, but one that exists is emptied.
  local coll = childNamed(set:getChildCollections(), name)
  if not coll and #photos > 0 then coll = ensure(catalog, set, name, false) end
  if coll then fill(catalog, coll, photos) end
  local miss = childNamed(set:getChildCollections(), missName)
  if not miss and #missing > 0 then miss = ensure(catalog, set, missName, false) end
  if miss then fill(catalog, miss, missing) end
  return #photos
end

-- Returns a short summary string. Raises an error when an edition could not be synced; the others
-- are done all the same, and the next run tries again.
local running = false
function Sync.run(data)
  if running then return 'Sync is already running.' end
  running = true
  local ok, res = LrTasks.pcall(function()
    local catalog = LrApplication.activeCatalog()
    local prefs = LrPrefs.prefsForPlugin()
    local withMissing = prefs.missingCollections ~= false
    local root = ensure(catalog, nil, 'Billerbook', true)
    local total, done, errors, used = 0, 0, {}, {}
    for _, e in ipairs(data.editions) do
      -- Two books with the same name share a set: their editions must not overwrite each other.
      local name = e.edition ~= '' and e.edition or 'Edition'
      local key = string.lower(e.project .. '/' .. name)
      if used[key] then name = name .. ' (' .. tostring(e.id) .. ')' end
      used[key] = true
      local good, n = LrTasks.pcall(syncEdition, catalog, root, e, name, withMissing)
      if good then
        total = total + n
        if n > 0 then done = done + 1 end
      else
        errors[#errors + 1] = e.project .. ' / ' .. name .. ': ' .. tostring(n)
        log:error('sync failed: ' .. errors[#errors])
      end
    end
    if #errors > 0 then error(table.concat(errors, '\n'), 0) end
    prefs.lastHash = data.hash
    prefs.lastSync = os.date('%Y-%m-%d %H:%M')
    log:info('synced ' .. done .. ' editions, ' .. total .. ' photos')
    return string.format('%d editions, %d photos in book collections.', done, total)
  end)
  running = false
  if not ok then error(res, 0) end
  return res
end

return Sync
