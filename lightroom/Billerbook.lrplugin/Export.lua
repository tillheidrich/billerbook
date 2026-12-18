-- Exports the photos of a Billerbook project as full-resolution JPEGs (with all Lightroom edits)
-- into the project's export folder. Billerbook then shows them sharp and prints from them.
-- Only photos that are new or edited since their last export are rendered again.
-- Writes files only; the catalog is not changed.
local LrBinding = import 'LrBinding'
local LrDialogs = import 'LrDialogs'
local LrFunctionContext = import 'LrFunctionContext'
local LrPrefs = import 'LrPrefs'
local LrTasks = import 'LrTasks'
local LrView = import 'LrView'
local Sync = require 'Sync'
local ExportRun = require 'ExportRun'

-- Photos of one project: in a book (any edition) or the whole selection (book + missing).
local function photosOf(project, scope)
  local ids = {}
  for _, e in ipairs(project.editions) do
    for _, id in ipairs(e.ids) do ids[#ids + 1] = id end
    if scope == 'all' then for _, id in ipairs(e.missing) do ids[#ids + 1] = id end end
  end
  return ExportRun.photos(ids)
end

local function ask(projects)
  return LrFunctionContext.callWithContext('billerbookExportDialog', function(context)
    local f = LrView.osFactory()
    local prefs = LrPrefs.prefsForPlugin()
    local props = LrBinding.makePropertyTable(context)
    local items = {}
    for i, p in ipairs(projects) do items[#items + 1] = { title = p.name, value = i } end
    props.project = 1
    for i, p in ipairs(projects) do if p.id == prefs.lastExportProject then props.project = i end end
    props.scope = prefs.lastExportScope or 'all'
    local bind = LrView.bind
    local contents = f:column {
      bind_to_object = props,
      spacing = f:control_spacing(),
      f:row {
        f:static_text { title = LOC '$$$/Billerbook/Export/Project=Photo book:', width = LrView.share 'label' },
        f:popup_menu { items = items, value = bind 'project', width_in_chars = 34 },
      },
      f:row {
        f:static_text { title = LOC '$$$/Billerbook/Export/Scope=Photos:', width = LrView.share 'label' },
        f:column {
          f:radio_button { title = LOC '$$$/Billerbook/Export/ScopeAll=All photos of the project’s collections (recommended at the start)', value = bind 'scope', checked_value = 'all' },
          f:radio_button { title = LOC '$$$/Billerbook/Export/ScopeBook=Only photos placed in the book', value = bind 'scope', checked_value = 'book' },
        },
      },
      f:row {
        f:static_text { title = LOC '$$$/Billerbook/Export/Folder=Folder:', width = LrView.share 'label' },
        f:static_text { title = bind { key = 'project', transform = function(v) return projects[v] and projects[v].folder or '' end }, width_in_chars = 46, height_in_lines = 2 },
      },
      f:static_text {
        title = LOC '$$$/Billerbook/Export/Hint=Full-size JPEG with your edits, sRGB, quality 95. Photos already exported and not edited since are skipped.',
        width_in_chars = 60, height_in_lines = 2,
      },
    }
    local r = LrDialogs.presentModalDialog {
      title = LOC '$$$/Billerbook/Export/Title=Export print files for Billerbook',
      contents = contents,
      actionVerb = LOC '$$$/Billerbook/Export/Go=Export',
    }
    if r ~= 'ok' then return nil end
    prefs.lastExportProject = projects[props.project].id
    prefs.lastExportScope = props.scope
    return projects[props.project], props.scope
  end)
end

LrTasks.startAsyncTask(function()
  local data, err = Sync.fetch()
  if not data then
    LrDialogs.message('Billerbook', err, 'warning')
    return
  end
  if not data.projects or #data.projects == 0 then
    LrDialogs.message('Billerbook', LOC '$$$/Billerbook/Export/NoProject=No Billerbook project uses this Lightroom catalog yet. In Billerbook choose Sources › Lightroom catalog and tick your collection, then try again.', 'info')
    return
  end
  local project, scope = ask(data.projects)
  if not project then return end

  local r = ExportRun.run(project, photosOf(project, scope))
  if #r.failed > 0 then
    local list = table.concat(r.failed, '\n', 1, math.min(#r.failed, 12))
    if #r.failed > 12 then list = list .. '\n…' end
    LrDialogs.message('Billerbook',
      LOC('$$$/Billerbook/Export/Failed=^1 of ^2 photos could not be exported. Usually the original is on a drive that is not connected.', #r.failed, r.total) .. '\n\n' .. list,
      'warning')
  elseif r.rendered == 0 and not r.canceled then
    LrDialogs.showBezel(LOC('$$$/Billerbook/Export/UpToDate=All ^1 photos are up to date.', r.total), 3)
  else
    LrDialogs.showBezel(LOC('$$$/Billerbook/Export/Done=Billerbook: ^1 photos exported.', r.rendered), 4)
  end
end)
