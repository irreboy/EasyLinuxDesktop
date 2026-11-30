/* DING: Desktop Icons New Generation for GNOME Shell
 *
 * Copyright (C) 2019 Sergio Costas (rastersoft@gmail.com)
 * Based on code original (C) Carlos Soriano
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
/* exported DesktopManager */
'use strict';
const GLib = imports.gi.GLib;
const GLibUnix = imports.gi.GLibUnix;
const Gtk = imports.gi.Gtk;
const Gdk = imports.gi.Gdk;
const Gio = imports.gi.Gio;
const GioUnix = imports.gi.GioUnix;
const ByteArray = imports.byteArray;

const FileItem = imports.fileItem;
const stackItem = imports.stackItem;
const DesktopGrid = imports.desktopGrid;
const DesktopIconsUtil = imports.desktopIconsUtil;
const Prefs = imports.preferences;
const BoxStore = imports.boxStore;
const Clima = imports.clima;
const Fondos = imports.fondos;
const AppWindow = imports.appWindow;
const Enums = imports.enums;
const NotifyX11UnderWayland = imports.notifyX11UnderWayland;
const DBusUtils = imports.dbusUtils;
const AskRenamePopup = imports.askRenamePopup;
const ShowErrorPopup = imports.showErrorPopup;
const TemplatesScriptsManager = imports.templatesScriptsManager;
const Thumbnails = imports.thumbnails;
const FileItemMenu = imports.fileItemMenu;
const AutoAr = imports.autoAr;
const SignalManager = imports.signalManager;

const Gettext = imports.gettext.domain('cajas-escritorio');

const _ = Gettext.gettext;

var DesktopManager = class {
    constructor(mainApp, dbusManager, desktopList, codePath, asDesktop, primaryIndex) {
        this.mainApp = mainApp;
        this._lastSelected = null;
        this.using_X11 = Gdk.Display.get_default().constructor.$gtype.name === 'GdkX11Display';
        if (asDesktop) {
            this.mainApp.hold(); // Don't close the application if there are no desktops
            this._hold_active = true;
            if (this.using_X11) {
                let usingWayland = GLib.getenv('XDG_SESSION_TYPE') == 'wayland';
                if (usingWayland) {
                    // the system is using Wayland, but GTK is using X11!!!!!!
                    DBusUtils.extensionControl.activate_action('disableTimer', null);
                    if (Prefs.desktopSettings.get_boolean('check-x11wayland')) {
                        this._notifyX11UnderWayland = new NotifyX11UnderWayland.NotifyX11UnderWayland(doNotShowAnymore => {
                            this._notifyX11UnderWayland = null;
                            if (doNotShowAnymore) {
                                Prefs.desktopSettings.set_boolean('check-x11wayland', false);
                            }
                        });
                    }
                }
            } else {
                // if the problem is fixed and appears again, DING should show the message
                Prefs.desktopSettings.set_boolean('check-x11wayland', true);
            }
        }
        this._selectedFiles = null;
        this._popupCounter = 0;

        this.dbusManager = dbusManager;
        this.autoAr = new AutoAr.AutoAr(this);

        this.templatesMonitor = new TemplatesScriptsManager.TemplatesScriptsManager(
            DesktopIconsUtil.getTemplatesDir(),
            TemplatesScriptsManager.TemplatesScriptsManagerFlags.HIDE_EXTENSIONS,
            this._newDocument.bind(this)
        );

        this._primaryIndex = primaryIndex;
        if (primaryIndex < desktopList.length) {
            this._primaryScreen = desktopList[primaryIndex];
        } else {
            this._primaryScreen = null;
        }
        this._clickX = 0;
        this._clickY = 0;
        this._clipboardRequestId = 0;
        this._dragList = null;
        this.dragItem = null;
        this.thumbnailLoader = new Thumbnails.ThumbnailLoader(this, codePath);
        this._codePath = codePath;
        this._asDesktop = asDesktop;
        this._desktopList = desktopList;
        this._desktops = [];
        this._desktopFilesChanged = false;
        this._readingDesktopFiles = false;
        this._desktopDir = DesktopIconsUtil.getDesktopDir();
        this.desktopFsId = this._desktopDir.query_info('id::filesystem', Gio.FileQueryInfoFlags.NONE, null).get_attribute_string('id::filesystem');
        this._updateWritableByOthers();
        this._monitorDesktopDir = this._desktopDir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this._monitorDesktopDir.set_rate_limit(1000);
        this._monitorDesktopDir.connect('changed', (obj, file, otherFile, eventType) => this._updateDesktopIfChanged(file, otherFile, eventType));

        this.fileItemMenu = new FileItemMenu.FileItemMenu(this);
        if (Prefs.schemaGnomeDarkSettings) {
            if (this._checkApplyDarkModeSetting()) {
                Prefs.schemaGnomeDarkSettings.connect('changed', (obj, key) => {
                    if (key === 'color-scheme') {
                        this._checkApplyDarkModeSetting();
                    }
                });
            }
        }
        this._showHidden = Prefs.gtkSettings.get_boolean('show-hidden');
        this.showDropPlace = Prefs.desktopSettings.get_boolean('show-drop-place');
        this.useNemo = Prefs.desktopSettings.get_boolean('use-nemo');
        this.showLinkEmblem = Prefs.desktopSettings.get_boolean('show-link-emblem');
        this.darkText = Prefs.desktopSettings.get_boolean('dark-text-in-labels');
        this._settingsId = Prefs.desktopSettings.connect('changed', (obj, key) => {
            if (key == 'dark-text-in-labels')  {
                this.darkText = Prefs.desktopSettings.get_boolean('dark-text-in-labels');
                this._updateDesktop().catch(e => {
                    print(`Exception while updating Desktop after Dark Text changed: ${e.message}\n${e.stack}`);
                });
                return;
            }
            if (key == 'show-link-emblem') {
                this.showLinkEmblem = Prefs.desktopSettings.get_boolean('show-link-emblem');
                this._updateDesktop().catch(e => {
                    print(`Exception while updating Desktop after Show Emblems changed: ${e.message}\n${e.stack}`);
                });
                return;
            }
            if (key == 'use-nemo') {
                this.useNemo = Prefs.desktopSettings.get_boolean('use-nemo');
                return;
            }
            if (key == 'icon-size') {
                this._fileList.forEach(x => x.removeFromGrid(false));
                for (let desktop of this._desktops) {
                    desktop.resizeGrid();
                }
                this._fileList.forEach(x => x.updateIcon());
                this._placeAllFilesOnGrids(true);
                return;
            }
            if (key == Enums.SortOrder.ORDER) {
                this.doArrangeRadioButtons();
                if (this.keepStacked) {
                    this.doStacks(true);
                } else {
                    this.doSorts(true);
                }
                return;
            }
            if (key == 'unstackedtypes') {
                if (this.keepStacked) {
                    this.doStacks(true);
                }
                return;
            }
            if (key == 'keep-stacked') {
                this.keepStacked = Prefs.desktopSettings.get_boolean('keep-stacked');
                if (!this.keepStacked) {
                    this._unstack();
                } else {
                    this.doStacks(true);
                }
                return;
            }
            if (key == 'keep-arranged') {
                this.keepArranged = Prefs.desktopSettings.get_boolean('keep-arranged');
                if (this.keepArranged) {
                    this.doSorts(true);
                }
                return;
            }
            this.showDropPlace = Prefs.desktopSettings.get_boolean('show-drop-place');
            this._updateDesktop().catch(e => {
                print(`Exception while updating Desktop after Settings Changed: ${e.message}\n${e.stack}`);
            });
        });
        Prefs.gtkSettings.connect('changed', (obj, key) => {
            if (key == 'show-hidden') {
                this._showHidden = Prefs.gtkSettings.get_boolean('show-hidden');
                this._updateDesktop().catch(e => {
                    print(`Exception while updating Desktop after Hidden Settings Changed: ${e.message}\n${e.stack}`);
                });
            }
        });
        Prefs.nautilusSettings.connect('changed', (obj, key) => {
            if (key == 'show-image-thumbnails') {
                this._updateDesktop().catch(e => {
                    print(`Exception while updating Desktop after Nautilus Settings Changed: ${e.message}\n${e.stack}`);
                });
            }
        });
        this._gtkIconTheme = Gtk.IconTheme.get_default();
        this._gtkIconTheme.connect('changed', () => {
            this._updateDesktop().catch(e => {
                print(`Exception while updating Desktop after Gtk Icon Theme Change: ${e.message}\n${e.stack}`);
            });
        });
        this._volumeMonitor = Gio.VolumeMonitor.get();
        this._volumeMonitor.connect('mount-added', () => {
            this._updateDesktop().catch(e => {
                print(`Exception while updating Desktop after mount added: ${e.message}\n${e.stack}`);
            });
        });
        this._volumeMonitor.connect('mount-removed', () => {
            this._updateDesktop().catch(e => {
                print(`Exception while updating Desktop after mount removed: ${e.message}\n${e.stack}`);
            });
        });

        this.rubberBand = false;

        let cssProvider = new Gtk.CssProvider();
        cssProvider.load_from_file(Gio.File.new_for_path(GLib.build_filenamev([codePath, 'stylesheet.css'])));
        Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), cssProvider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        cssProvider = undefined;
        this._configureSelectionColor();
        this.boxStore = new BoxStore.BoxStore();
        this.clima = new Clima.Clima();
        this.fondos = new Fondos.Fondos();
        this._createDesktopBackgroundMenu();
        this._createGridWindows();
        this._programarClima();
        this._programarRotacionFondo();

        DBusUtils.NautilusFileOperations2.connectToProxy('g-properties-changed', this._undoStatusChanged.bind(this));
        DBusUtils.GtkVfsMetadata.connectSignalToProxy('AttributeChanged', this._metadataChanged.bind(this));
        this._allFileList = null;
        this._fileList = [];
        this._forcedExit = false;
        this._updateDesktop().catch(e => {
            print(`Exception while Initiating Desktop: ${e.message}\n${e.stack}`);
        });

        this._scriptsList = [];

        this.ignoreKeys = [Gdk.KEY_space, Gdk.KEY_Shift_L, Gdk.KEY_Shift_R, Gdk.KEY_Control_L, Gdk.KEY_Control_R, Gdk.KEY_Caps_Lock, Gdk.KEY_Shift_Lock, Gdk.KEY_Meta_L, Gdk.KEY_Meta_R, Gdk.KEY_Alt_L, Gdk.KEY_Alt_R, Gdk.KEY_Super_L, Gdk.KEY_Super_R, Gdk.KEY_ISO_Level3_Shift, Gdk.KEY_ISO_Level5_Shift];


        // Check if Nautilus is available
        try {
            DesktopIconsUtil.trySpawn(null, ['nautilus', '--version']);
        } catch (e) {
            this._errorWindow = new ShowErrorPopup.ShowErrorPopup(_('Nautilus File Manager not found'),
                _('The Nautilus File Manager is mandatory to work with Zorin Desktop Icons.'),
                true);
        }
        this._pendingDropFiles = {};
        if (this._asDesktop) {
            const signalAdd = GLibUnix.signal_add ?? GLibUnix.signal_add_full;
            this._sigtermID = signalAdd(GLib.PRIORITY_DEFAULT, 15, () => {
                GLib.source_remove(this._sigtermID);
                // El guardado va con retardo: sin esto, lo ultimo que se toque
                // antes de cerrar sesion no llega al JSON.
                this.boxStore.flush();
                this._pararClima();
                this._pararFondos();
                this._cerrarApp();
                for (let desktop of this._desktops) {
                    desktop.destroy();
                }
                this._desktops = [];
                this._forcedExit = true;
                if (this._desktopEnumerateCancellable) {
                    this._desktopEnumerateCancellable.cancel();
                }
                if (this._hold_active) {
                    this.mainApp.release();
                    this._hold_active = false;
                }
                return false;
            });
        }
        if (this._asDesktop) {
            this._dbusAdvertiseUpdate();
        }
    }

    _metadataChanged(proxy, nameOwner, args) {
        let filepath = GLib.build_filenamev([GLib.get_home_dir(), args[1]]);
        if (this._desktopDir.get_path() === GLib.path_get_dirname(filepath)) {
            for (let fileItem of this.updateFileList()) {
                if (fileItem.path == filepath) {
                    fileItem.updatedMetadata();
                    break;
                }
            }
        }
    }

    updateFileList() {
        let updateFileList;
        if (this._allFileList && (this._allFileList.length > 0)) {
            updateFileList = this._allFileList;
        } else {
            updateFileList = this._fileList;
        }
        return updateFileList;
    }

    _dbusAdvertiseUpdate() {
        DBusUtils.extensionControl.connect('action-state-changed', (actionGroup, actionName, data) => {
            if (actionName == 'desktopGeometry') {
                this.updateGridWindows(data.recursiveUnpack());
            }
        });
        DBusUtils.extensionControl.connect('action-added', (actionGroup, actionName) => {
            // this signal allows us to know when the action is available and we can read the initial value
            if (actionName == 'desktopGeometry') {
                let data = DBusUtils.extensionControl.get_action_state('desktopGeometry');
                this.updateGridWindows(data.recursiveUnpack());
            }
        });
        // This is required to trigger the 'action-added' signal
        DBusUtils.extensionControl.list_actions();
    }

    updateGridWindows(newdesktoplist) {
        if ((newdesktoplist.length > 0) && ('primaryMonitor' in newdesktoplist[0])) {
            this._primaryIndex = newdesktoplist[0].primaryMonitor;
        }
        if (newdesktoplist.length != this._desktopList.length) {
            this._fileList.forEach(x => x.removeFromGrid(false));
            this._desktopList = newdesktoplist;
            if (this._primaryIndex < this._desktopList.length) {
                this._primaryScreen = this._desktopList[this._primaryIndex];
            } else {
                this._primaryScreen = null;
            }
            this._createGridWindows();
            this._placeAllFilesOnGrids(true);
            return;
        }
        let monitorschanged = [];
        let gridschanged = [];
        for (let index = 0; index < newdesktoplist.length; index++) {
            let area = newdesktoplist[index];
            let area2 = this._desktopList[index];
            if ((area.x != area2.x) ||
                (area.y != area2.y) ||
                (area.width != area2.width) ||
                (area.height != area2.height) ||
                (area.scaleFactor !== area2.scaleFactor) ||
                (area.monitorIndex != area2.monitorIndex)) {
                monitorschanged.push(index);
                gridschanged.push(index);
                continue;
            }
            if ((area.marginTop != area2.marginTop) ||
                (area.marginBottom != area2.marginBottom) ||
                (area.marginLeft != area2.marginLeft) ||
                (area.marginRight != area2.marginRight)) {
                if (!gridschanged.includes(index)) {
                    gridschanged.push(index);
                }
            }
        }
        if (gridschanged.length > 0) {
            this._fileList.forEach(x => x.removeFromGrid(false));
            for (let gridindex of gridschanged) {
                let desktop = this._desktops[gridindex];
                desktop.updateGridDescription(newdesktoplist[gridindex]);
                if (monitorschanged.includes(gridindex)) {
                    desktop.resizeWindow();
                }
                desktop.resizeGrid();
            }
            this._desktopList = newdesktoplist;
            this._reattachBoxesToMonitors();
            this._placeAllFilesOnGrids(true);
        }
        if (this._primaryIndex < this._desktopList.length) {
            this._primaryScreen = this._desktopList[this._primaryIndex];
        } else {
            this._primaryScreen = null;
        }
    }

    _createGridWindows() {
        for (let desktop of this._desktops) {
            desktop.destroy();
        }
        this._desktops = [];
        for (let desktopIndex in this._desktopList) {
            let desktop = this._desktopList[desktopIndex];
            let desktopName;
            if (this._asDesktop) {
                // this name must match the one used in emulateX11WindowType
                desktopName = `Desktop Icons ${desktop.monitorIndex + 1}`;
            } else {
                desktopName = `DING ${desktop.monitorIndex + 1}`;
            }
            this._desktops.push(new DesktopGrid.DesktopGrid(this, desktopName, desktop, this._asDesktop));
        }
        this._reattachBoxesToMonitors();
    }

    _configureSelectionColor() {
        this._contextWidget = new Gtk.WidgetPath();
        this._contextWidget.append_type(Gtk.Widget);

        this._styleContext = new Gtk.StyleContext();
        this._styleContext.set_path(this._contextWidget);
        this._styleContext.add_class('view');
        this._cssProviderSelection = new Gtk.CssProvider();
        this._styleContext.connect('changed', () => {
            Gtk.StyleContext.remove_provider_for_screen(Gdk.Screen.get_default(), this._cssProviderSelection);
            this._setSelectionColor();
        });
        this._setSelectionColor();
    }

    _setSelectionColor() {
        this.selectColor = this._styleContext.get_background_color(Gtk.StateFlags.SELECTED);
        let style = `.desktop-icons-selected {
            background-color: rgba(${this.selectColor.red * 255},${this.selectColor.green * 255}, ${this.selectColor.blue * 255}, 0.5);
            border-color: rgba(${this.selectColor.red * 255},${this.selectColor.green * 255}, ${this.selectColor.blue * 255}, 0);
        }
        .desktop-icons-keyboard-selected:not(:backdrop) {
            background-color: rgba(${this.selectColor.red * 255},${this.selectColor.green * 255}, ${this.selectColor.blue * 255}, 0.5);
            border-color: rgba(${this.selectColor.red * 255},${this.selectColor.green * 255}, ${this.selectColor.blue * 255}, 0.8);
        }`;
        this._cssProviderSelection.load_from_data(style);
        Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), this._cssProviderSelection, 600);
    }

    _checkApplyDarkModeSetting() {
        try {
            let displayGtkSettings = Gtk.Settings.get_for_screen(Gdk.Screen.get_default());
            displayGtkSettings.gtk_application_prefer_dark_theme = Prefs.schemaGnomeDarkSettings.get_string('color-scheme') === 'prefer-dark';
            return true;
        } catch (e) {
            return false;
        }
    }

    clearFileCoordinates(fileList, dropCoordinates) {
        for (let element of fileList) {
            let file = Gio.File.new_for_uri(element);
            if (!file.is_native() || !file.query_exists(null)) {
                if (dropCoordinates != null) {
                    this._pendingDropFiles[file.get_basename()] = dropCoordinates;
                }
                continue;
            }
            let info = new Gio.FileInfo();
            info.set_attribute_string('metadata::nautilus-icon-position', '');
            if (dropCoordinates != null) {
                info.set_attribute_string('metadata::nautilus-drop-position', `${dropCoordinates[0]},${dropCoordinates[1]}`);
            }
            try {
                file.set_attributes_from_info(info, Gio.FileQueryInfoFlags.NONE, null);
            } catch (e) {}
        }
    }

    doMoveWithDragAndDrop(xOrigin, yOrigin, xDestination, yDestination) {
        let keepArranged = this.keepArranged || this.keepStacked;
        if (this.sortSpecialFolders && keepArranged) {
            return;
        }
        // Find the grid where the destination lies and aim towards the positive side, middle of grid to ensure drop in the grid
        for (let desktop of this._desktops) {
            let grid = desktop.getGridAt(xDestination, yDestination, true);
            if (grid !== null) {
                xDestination = grid[0] + desktop._elementWidth / 2;
                yDestination = grid[1] + desktop._elementHeight / 2;
                break;
            }
        }
        let deltaX = xDestination - xOrigin;
        let deltaY = yDestination - yOrigin;
        let targetBox = null;
        if (this.boxStore.hasBoxes) {
            for (let desktop of this._desktops) {
                targetBox = desktop.boxAtGlobal(xDestination, yDestination);
                if (targetBox) {
                    break;
                }
            }
        }
        let fileItems = [];
        for (let item of this._fileList) {
            if (item.isSelected) {
                if (keepArranged) {
                    if (item.isSpecial) {
                        fileItems.push(item);
                        item.removeFromGrid(false);
                        let [x, y, a, b, c] = item.getCoordinates();
                        item.savedCoordinates = [x + deltaX, y + deltaY];
                    } else {
                        continue;
                    }
                } else {
                    fileItems.push(item);
                    item.removeFromGrid(false);
                    let [x, y, a, b, c] = item.getCoordinates();
                    item.savedCoordinates = [x + deltaX, y + deltaY];
                }
            }
        }
        if (this.boxStore.hasBoxes) {
            for (let item of fileItems) {
                this.boxStore.setAssignment(item.uri, targetBox ? targetBox.id : BoxStore.LIBRE);
            }
            // Recolocar todo: la caja destino puede haber crecido para hacerle
            // sitio, y sus celdas nuevas pueden estar ocupadas por otros iconos.
            this.relayoutForBoxes();
        } else {
            // force to store the new coordinates
            this._addFilesToDesktop(fileItems, Enums.StoredCoordinates.OVERWRITE);
        }
        fileItems = undefined;
        if (this.keepArranged) {
            this._updateDesktop().catch(e => {
                print(`Exception while doing move with drag and drop and keeping arranged: ${e.message}\n${e.stack}`);
            });
        }
    }

    onDragBegin(item) {
        this.dragItem = item;
    }

    onDragMotion(x, y) {
        if (this.dragItem === null) {
            for (let desktop of this._desktops) {
                desktop.refreshDrag([[0, 0]], x, y);
            }
            return;
        }
        if (this._dragList === null) {
            let itemList = this.getCurrentSelection(false);
            if (!itemList) {
                return;
            }
            let [x1, y1, x2, y2, c] = this.dragItem.getCoordinates();
            let oX = x1;
            let oY = y1;
            this._dragList = [];
            for (let item of itemList) {
                [x1, y1, x2, y2, c] = item.getCoordinates();
                this._dragList.push([x1 - oX, y1 - oY]);
            }
        }
        for (let desktop of this._desktops) {
            desktop.refreshDrag(this._dragList, x, y);
        }
    }

    onDragLeave() {
        this._dragList = null;
        for (let desktop of this._desktops) {
            desktop.refreshDrag(null, 0, 0);
        }
    }

    onDragEnd() {
        this.dragItem = null;
    }

    onDragDataReceived(context, xDestination, yDestination, selection, info, forceLocal, forceCopy) {
        this.onDragLeave();
        let fileList = DesktopIconsUtil.getFilesFromNautilusDnD(selection, info);
        if (forceLocal) {
            info = Enums.DndTargetInfo.DING_ICON_LIST;
        }
        switch (info) {
        case Enums.DndTargetInfo.DING_ICON_LIST:
            if (fileList.length != 0) {
                let [xOrigin, yOrigin, a, b, c] = this.dragItem.getCoordinates();
                this.doMoveWithDragAndDrop(xOrigin, yOrigin, xDestination, yDestination);
                Gtk.drag_finish(context, true, true, Gtk.get_current_event_time());
            }
            break;
        case Enums.DndTargetInfo.GNOME_ICON_LIST:
        case Enums.DndTargetInfo.URI_LIST:
            if (fileList.length != 0) {
                this.clearFileCoordinates(fileList, [xDestination, yDestination]);
                let data = Gio.File.new_for_uri(fileList[0]).query_info('id::filesystem', Gio.FileQueryInfoFlags.NONE, null);
                let idFS = data.get_attribute_string('id::filesystem');
                if ((this.desktopFsId == idFS) && !forceCopy) {
                    DBusUtils.RemoteFileOperations.MoveURIsRemote(fileList, `file://${GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP)}`);
                    Gtk.drag_finish(context, true, true, Gtk.get_current_event_time());
                } else {
                    DBusUtils.RemoteFileOperations.CopyURIsRemote(fileList, `file://${GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP)}`);
                    Gtk.drag_finish(context, true, false, Gtk.get_current_event_time());
                }
            } else {
                Gtk.drag_finish(context, false, false, Gtk.get_current_event_time());
            }
            break;
        case Enums.DndTargetInfo.TEXT_PLAIN:
            if (fileList.length != 0) {
                let dropCoordinates = [xDestination, yDestination];
                this.detectURLorText(fileList, dropCoordinates);
                Gtk.drag_finish(context, true, false, Gtk.get_current_event_time());
            } else {
                Gtk.drag_finish(context, false, false, Gtk.get_current_event_time());
            }
            break;

        default:
            Gtk.drag_finish(context, false, false, Gtk.get_current_event_time());
            break;
        }
    }

    detectURLorText(fileList, dropCoordinates) {
        /**
         *
         * @param str
         */
        function isValidURL(str) {
            var pattern = new RegExp('^(https|http|ftp|rtsp|mms)?:\\/\\/?' +
            '((([a-z\\d]([a-z\\d-]*[a-z\\d])*)\\.)+[a-z]{2,}|' +
            '((\\d{1,3}\\.){3}\\d{1,3}))' +
            '(\\:\\d+)?(\\/[-a-z\\d%_.~+]*)*' +
            '(\\?[;&a-z\\d%_.~+=-]*)?' +
            '(\\#[-a-z\\d_]*)?$', 'i');
            return !!pattern.test(str);
        }
        let text = fileList.toString();
        if (isValidURL(text)) {
            this.writeURLlinktoDesktop(text, dropCoordinates);
        } else {
            let filename = 'Dragged Text';
            let now = Date().valueOf().split(' ').join('').replace(/:/g, '-');
            filename = `${filename}-${now}`;
            DesktopIconsUtil.writeTextFileToDesktop(text, filename, dropCoordinates);
        }
    }

    writeURLlinktoDesktop(link, dropCoordinates) {
        let filename = link.split('?')[0];
        filename = filename.split('//')[1];
        filename = filename.split('/')[0];
        let now = Date().valueOf().split(' ').join('').replace(/:/g, '-');
        filename = `${filename}-${now}`;
        this.writeHTMLTypeLink(filename, link, dropCoordinates);
    }


    writeHTMLTypeLink(filename, link, dropCoordinates) {
        filename += '.html';
        let body = ['<html>', '<head>', `<meta http-equiv="refresh" content="0; url=${link}" />`, '</head>', '<body>', '</body>', '</html>'];
        body = body.join('\n');
        DesktopIconsUtil.writeTextFileToDesktop(body, filename, dropCoordinates);
    }

    fillDragDataGet(info) {
        let fileList = this.getCurrentSelection(false);
        if (fileList == null) {
            return null;
        }
        let atom;
        switch (info) {
        case Enums.DndTargetInfo.DING_ICON_LIST:
            atom = Gdk.atom_intern('x-special/ding-icon-list', false);
            break;
        case Enums.DndTargetInfo.GNOME_ICON_LIST:
            atom = Gdk.atom_intern('x-special/gnome-icon-list', false);
            break;
        case Enums.DndTargetInfo.URI_LIST:
            atom = Gdk.atom_intern('text/uri-list', false);
            break;
        default:
            return null;
        }
        let data = '';
        for (let fileItem of fileList) {
            data += fileItem.uri;
            if (info === Enums.DndTargetInfo.GNOME_ICON_LIST) {
                let coordinates = fileItem.getCoordinates();
                if (coordinates != null) {
                    data += `\r${coordinates[0]}:${coordinates[1]}:${coordinates[2] - coordinates[0] + 1}:${coordinates[3] - coordinates[1] + 1}`;
                }
            }
            data += '\r\n';
        }
        return [atom, data];
    }

    onPressButton(x, y, event, grid) {
        this._clickX = Math.floor(x);
        this._clickY = Math.floor(y);
        this._clickGrid = grid;
        let button = event.get_button()[1];
        if (button === 1 && event.get_event_type() === Gdk.EventType.DOUBLE_BUTTON_PRESS) {
            const dentroDeCaja = grid && grid.boxAtGlobal(x, y);
            if (!dentroDeCaja) {
                this.toggleDesktopVisibility();
                return;
            }
        }
        let state = event.get_state()[1];
        if (button == 1) {
            let shiftPressed = !!(state & Gdk.ModifierType.SHIFT_MASK);
            let controlPressed = !!(state & Gdk.ModifierType.CONTROL_MASK);
            if (!shiftPressed && !controlPressed) {
                // clear selection
                this.unselectAll();
            }
            this._startRubberband(x, y);
        }
        if (button == 3) {
            this._prepareMenu();
            this._menu.popup_at_pointer(event);
        }
    }

    _prepareMenu() {
        let templates = this.templatesMonitor.createMenu();
        if (templates === null) {
            this._newDocumentItem.hide();
        } else {
            this._newDocumentItem.set_submenu(templates);
            this._newDocumentItem.show_all();
        }
        this._pasteMenuItem.set_sensitive(false);
        this._syncUndoRedo();
        this._updateClipBoard().catch(e => {
            print(`Exception while updating the clipboard: ${e.message}\n${e.stack}`);
        });
    }

    async _updateClipBoard() {
        let atom = Gdk.Atom.intern('CLIPBOARD', false);
        let atom2 = Gdk.Atom.intern('x-special/gnome-copied-files', false);
        let clipboard = Gtk.Clipboard.get(atom);
        this._isCut = false;
        this._clipboardFiles = null;
        /*
            * Reading the clipboard does an IPC round-trip to the clipboard owner, which can take arbitrarily long
            * (a busy or hung owner, or a very big clipboard), so it is done asynchronously to avoid blocking the
            * desktop. Remember which request is the most recent one, so a slow reply can never overwrite the
            * result of a newer request.
            */
        const requestId = ++this._clipboardRequestId;
        /*
            * Before Gnome Shell 40, St API couldn't access binary data in the clipboard, only text data. Also, the
            * original Desktop Icons was a pure extension, so it was limited to what Clutter and St offered. That was
            * the reason why Nautilus accepted a text format for CUT and COPY operations in the form
            *
            *     x-special/nautilus-clipboard
            *     OPERATION
            *     FILE_URI
            *     [FILE_URI]
            *     [...]
            *
            * In Gnome Shell 40, St was enhanced and now it supports binary data; that's why Nautilus migrated to a
            * binary format identified by the atom 'x-special/gnome-copied-files', where the CUT or COPY operation is
            * shared.
            *
            * To maintain compatibility, we first check if there's binary data in that atom, and if not, we check if
            * there is text data in the old format.
            */
        let text;
        const data = await this._readClipboardContents(clipboard, atom2);
        if (data) {
            text = `x-special/nautilus-clipboard\n${ByteArray.toString(data)}\n`;
        } else {
            text = await this._readClipboardText(clipboard);
            if (text && !text.endsWith('\n')) {
                text += '\n';
            }
        }
        // A newer request was started while this one was in flight; let it win.
        if (requestId !== this._clipboardRequestId) {
            return false;
        }
        this._setClipboardContent(text);
        return true;
    }

    _readClipboardContents(clipboard, atom) {
        return new Promise(resolve => {
            // The SelectionData is only valid inside the callback, so the bytes must be
            // extracted here, not after the await. It is non-null even when the target is
            // unavailable, with a negative length.
            clipboard.request_contents(atom, (clip, data) => {
                resolve(data && (data.get_length() > 0) ? data.get_data() : null);
            });
        });
    }

    _readClipboardText(clipboard) {
        return new Promise(resolve => {
            clipboard.request_text((clip, text) => resolve(text));
        });
    }

    _setClipboardContent(text) {
        let [valid, isCut, files] = this._parseClipboardText(text);
        if (valid) {
            this._isCut = isCut;
            this._clipboardFiles = files;
        }
        this._pasteMenuItem.set_sensitive(valid);
    }

    _syncUndoRedo() {
        if (!DBusUtils.RemoteFileOperations.isAvailable) {
            this._undoMenuItem.hide();
            this._redoMenuItem.hide();
            return;
        }
        switch (DBusUtils.RemoteFileOperations.UndoStatus()) {
        case Enums.UndoStatus.UNDO:
            this._undoMenuItem.show();
            this._redoMenuItem.hide();
            break;
        case Enums.UndoStatus.REDO:
            this._undoMenuItem.hide();
            this._redoMenuItem.show();
            break;
        default:
            this._undoMenuItem.hide();
            this._redoMenuItem.hide();
            break;
        }
    }

    _undoStatusChanged(proxy, properties, test) {
        if ('UndoStatus' in properties.deep_unpack()) {
            this._syncUndoRedo();
        }
    }

    _doUndo() {
        DBusUtils.RemoteFileOperations.UndoRemote();
    }

    _doRedo() {
        DBusUtils.RemoteFileOperations.RedoRemote();
    }

    showPopup() {
        this._popupCounter++;
    }

    hidePopup() {
        if (this._popupCounter > 0)
            this._popupCounter--;
        else
            console.log("Mismatched hidePopup() and showPopup() calls");
    }

    _getTopLeftIcon() {
        if (this._fileList.length == 0) {
            return null;
        }
        let currentCoords = null;
        let currentItem = null;
        for (let item of this._fileList) {
            const newCoords = item.getCoordinates();
            if ((currentCoords === null) || (newCoords[0] < currentCoords[0]) || (newCoords[1] < currentCoords[1])) {
                currentCoords = newCoords;
                currentItem = item;
            }
        }
        return currentItem;
    }

    _getBottomRightIcon() {
        if (this._fileList.length == 0) {
            return null;
        }
        let currentCoords = null;
        let currentItem = null;
        for (let item of this._fileList) {
            const newCoords = item.getCoordinates();
            if ((currentCoords === null) || (newCoords[0] > currentCoords[0]) || (newCoords[1] > currentCoords[1])) {
                currentCoords = newCoords;
                currentItem = item;
            }
        }
        return currentItem;
    }

    _setIconAsSelected(icon) {
        this._fileList.forEach(fileItem => fileItem.isKeyboardSelected = fileItem === icon);
    }

    _getLastKeyboardIcon() {
        if ((this._lastSelected !== null) && this._fileList.includes(this._lastSelected)) {
            this._setIconAsSelected(this._lastSelected);
            return this._lastSelected;
        }
        return null;
    }

    _getCurrentKeyboardIcon() {
        let currentKeyboardIcon = null;

        for (let fileItem of this._fileList) {
            if ((currentKeyboardIcon === null) && (fileItem.isKeyboardSelected)) {
                currentKeyboardIcon = fileItem;
            } else {
                if (fileItem.isKeyboardSelected) {
                    fileItem.isKeyboardSelected = false;
                }
            }
        }
        return currentKeyboardIcon;
    }

    onKeyRelease(event, grid) {
        if (this._popupCounter != 0)
            return false;
        const isCtrl = (event.get_state()[1] & Gdk.ModifierType.CONTROL_MASK) != 0;
        const isShift = (event.get_state()[1] & Gdk.ModifierType.SHIFT_MASK) != 0;
        const symbol = event.get_keyval()[1];
        if ((symbol == Gdk.KEY_Left) || (symbol == Gdk.KEY_Right) ||
           (symbol == Gdk.KEY_Up) || (symbol == Gdk.KEY_Down)) {
            let selected = this._getCurrentKeyboardIcon();
            // if there is no selected icon, select the last selected icon
            if (!selected) {
                selected = this._getLastKeyboardIcon();
                if (selected) {
                    return false;
                }
            }
            // if there is no last selected, or the last selected isn't in the desktop
            // (for example, because it was deleted), select the top-left icon.
            if (!selected) {
                selected = this._getTopLeftIcon();
                if (selected) {
                    selected.isKeyboardSelected = true;
                }
                this._lastSelected = selected;
                return false;
            }
            let selectedCoordinates = selected.getCoordinates();
            let index;
            let multiplier;
            switch (symbol) {
            case Gdk.KEY_Left:
                index = 0;
                multiplier = -1;
                break;
            case Gdk.KEY_Right:
                index = 0;
                multiplier = 1;
                break;
            case Gdk.KEY_Up:
                index = 1;
                multiplier = -1;
                break;
            case Gdk.KEY_Down:
                index = 1;
                multiplier = 1;
                break;
            }
            let newDistance = null;
            let newItem = null;
            for (let item of this._fileList) {
                let itemCoordinates = item.getCoordinates();
                if ((selectedCoordinates[index] * multiplier) >= (itemCoordinates[index] * multiplier)) {
                    continue;
                }
                let distance = Math.pow(selectedCoordinates[0] - itemCoordinates[0], 2) + Math.pow(selectedCoordinates[1] - itemCoordinates[1], 2);
                if ((newDistance === null) || (newDistance > distance)) {
                    newDistance = distance;
                    newItem = item;
                }
            }
            if (newItem === null) {
                newItem = selected;
            } else {
                selected.isKeyboardSelected = false;
                if (isCtrl || isShift) {
                    selected.setSelected();
                }
            }
            newItem.isKeyboardSelected = true;
            this._lastSelected = newItem;
            return false;
        }
        return false;
    }

    onKeyPress(window, event, grid) {
        if (this._popupCounter != 0) {
            return false;
        }

        const symbol = event.get_keyval()[1];
        const isCtrl = (event.get_state()[1] & Gdk.ModifierType.CONTROL_MASK) != 0;
        const isShift = (event.get_state()[1] & Gdk.ModifierType.SHIFT_MASK) != 0;
        const isAlt = (event.get_state()[1] & Gdk.ModifierType.MOD1_MASK) != 0;
        const selection = this.getCurrentSelection(false);
        if (symbol == Gdk.KEY_Home) {
            this._setIconAsSelected(this._getTopLeftIcon());
            return true;
        } else if (symbol == Gdk.KEY_End) {
            this._setIconAsSelected(this._getBottomRightIcon());
            return true;
        } else if (isCtrl && (symbol === Gdk.KEY_space)) {
            const selected = this._getCurrentKeyboardIcon();
            if (selected !== null) {
                selected.toggleSelected();
                return true;
            }
        } else if (isCtrl && isShift && ((symbol == Gdk.KEY_Z) || (symbol == Gdk.KEY_z))) {
            this._doRedo();
            return true;
        } else if (isCtrl && ((symbol == Gdk.KEY_Z) || (symbol == Gdk.KEY_z))) {
            this._doUndo();
            return true;
        } else if (isCtrl && ((symbol == Gdk.KEY_C) || (symbol == Gdk.KEY_c))) {
            this.doCopy();
            return true;
        } else if (isCtrl && ((symbol == Gdk.KEY_X) || (symbol == Gdk.KEY_x))) {
            this.doCut();
            return true;
        } else if (isCtrl && ((symbol == Gdk.KEY_V) || (symbol == Gdk.KEY_v))) {
            this._pasteFromClipboard().catch(e => {
                print(`Exception while pasting from the clipboard: ${e.message}\n${e.stack}`);
            });
            return true;
        } else if (isAlt && (symbol == Gdk.KEY_Return)) {
            let currentSelection = this.getCurrentSelection(true);
            DBusUtils.RemoteFileOperations.ShowItemPropertiesRemote(currentSelection, event.get_time());
            return true;
        } else if (symbol == Gdk.KEY_Return) {
            if (selection && (selection.length == 1)) {
                selection[0].doOpen();
                return true;
            }
        } else if (symbol == Gdk.KEY_Delete) {
            if (isShift) {
                this.doDeletePermanently();
            } else {
                this.doTrash();
            }
            return true;
        } else if (symbol == Gdk.KEY_F2) {
            if (selection && (selection.length == 1)) {
                // Support renaming other grids file items.
                this.doRename(selection[0], false);
                return true;
            }
        } else if (selection && symbol == Gdk.KEY_space) {
            // Support previewing other grids file items.
            DBusUtils.RemoteFileOperations.ShowFileRemote(selection[0].uri, 0, true);
            return true;
        } else if (isCtrl && ((symbol == Gdk.KEY_A) || (symbol == Gdk.KEY_a))) {
            this._selectAll();
            return true;
        } else if (symbol == Gdk.KEY_F5) {
            this._updateDesktop().catch(e => {
                print(`Exception while updating Desktop after pressing F5: ${e.message}\n${e.stack}`);
            });
            return true;
        } else if (isCtrl && ((symbol == Gdk.KEY_H) || (symbol == Gdk.KEY_h))) {
            Prefs.gtkSettings.set_boolean('show-hidden', !this._showHidden);
            return true;
        } else if (isCtrl && ((symbol == Gdk.KEY_F) || (symbol == Gdk.KEY_f))) {
            this.findFiles(window);
            return true;
        } else if (symbol == Gdk.KEY_Escape) {
            this.unselectAll();
            if (this.searchString) {
                this.searchString = null;
            }
            return true;
        } else if (isCtrl && isShift && ((symbol == Gdk.KEY_N) || (symbol == Gdk.KEY_n))) {
            this.doNewFolder();
            return true;
        } else if ((symbol == Gdk.KEY_Menu) || ((symbol == Gdk.KEY_F10) && (isShift))) {
            if (selection) {
                this.fileItemMenu.showMenu(selection[0], event, true);
            } else {
                this._prepareMenu();
                this._menu.popup_at_pointer(event);
            }
            return true;
        } else if (isCtrl && (symbol == Gdk.KEY_plus)) {
            Prefs.increase_icon_size();
            return true;
        } else if (isCtrl && (symbol == Gdk.KEY_minus)) {
            Prefs.decrease_icon_size();
            return true;
        } else {
            if (this.ignoreKeys.includes(symbol)) {
                return false;
            }
            let key = String.fromCharCode(Gdk.keyval_to_unicode(symbol));
            if (this.keypressTimeoutID && this.searchString) {
                this.searchString = this.searchString.concat(key);
            } else {
                this.searchString = key;
            }
            if (this.searchString != '') {
                let found = this.scanForFiles(this.searchString, false);
                if (found) {
                    if ((this.getNumberOfSelectedItems() >= 1) && !this.keypressTimeoutID) {
                        let windowError = new ShowErrorPopup.ShowErrorPopup(
                            _('Clear Current Selection before New Search'),
                            null,
                            true);
                        windowError.timeoutClose(2000);
                        return true;
                    }
                    this._refreshSearchTimeout();
                    this.findFiles(window, this.searchString);
                }
            }
            return true;
        }
        return false;
    }

    unselectAll() {
        this._fileList.map(f => {
            f.unsetSelected();
            f.isKeyboardSelected = false;
        });
    }

    _refreshSearchTimeout() {
        if (this.keypressTimeoutID) {
            GLib.source_remove(this.keypressTimeoutID);
            this.keypressTimeoutID = null;
        }
        if (Prefs.a11YKeyboard) {
            // if the user has enabled any keyboard assistive technology,
            // disable the timeout to hide the search window
            if (Prefs.a11YKeyboard.get_boolean('stickykeys-enable') ||
                Prefs.a11YKeyboard.get_boolean('slowkeys-enable') ||
                Prefs.a11YKeyboard.get_boolean('bouncekeys-enable') ||
                Prefs.a11YKeyboard.get_boolean('mousekeys-enable')) {
                    return;
            }
        }
        if (Prefs.a11YApplications) {
            // if the user has enabled the screen reader,
            // disable the timeout to hide the search window
            if (Prefs.a11YApplications.get_boolean('screen-reader-enabled')) {
                return;
            }
        }

        this.keypressTimeoutID = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
            this.searchString = null;
            this.keypressTimeoutID = null;
            if (this._findFileWindow) {
                this._findFileWindow.response(Gtk.ResponseType.OK);
            }
            return false;
        });
    }
    findFiles(window, text) {
        this._findFileWindow = new Gtk.Dialog({
            transientFor: window,
            use_header_bar: true,
            window_position: Gtk.WindowPosition.CENTER_ON_PARENT,
            resizable: false,
        });
        this._findFileButton = this._findFileWindow.add_button(_('OK'), Gtk.ResponseType.OK);
        this._findFileButton.sensitive = false;
        this._findFileWindow.add_button(_('Cancel'), Gtk.ResponseType.CANCEL);
        this._findFileWindow.set_modal(true);
        this._findFileWindow.set_title(_('Find Files on Desktop'));
        DesktopIconsUtil.windowHidePagerTaskbarModal(this._findFileWindow, true);
        let contentArea = this._findFileWindow.get_content_area();
        this._findFileTextArea = new Gtk.Entry();
        contentArea.pack_start(this._findFileTextArea, true, true, 5);
        contentArea = undefined;
        this._findFileSignalManager = new SignalManager.SignalManager();
        this._findFileSignalManager.connectSignal(this._findFileTextArea, 'activate', () => {
            if (this._findFileButton.sensitive) {
                this._findFileWindow.response(Gtk.ResponseType.OK);
            }
        });
        this._findFileSignalManager.connectSignal(this._findFileTextArea, 'changed', () => {
            let context = this._findFileTextArea.get_style_context();
            if (this.scanForFiles(this._findFileTextArea.text, true)) {
                this._findFileButton.sensitive = true;
                if (context.has_class('not-found')) {
                    context.remove_class('not-found');
                }
            } else {
                this._findFileButton.sensitive = false;
                this._findFileTextArea.error_bell();
                if (!context.has_class('not-found')) {
                    context.add_class('not-found');
                }
            }
            this._refreshSearchTimeout();
        });
        this._findFileTextArea.grab_focus_without_selecting();
        if (text) {
            this._findFileTextArea.set_text(text);
            this._findFileTextArea.set_position(text.length);
        } else {
            this.scanForFiles(null);
        }
        this._findFileWindow.show_all();
        this._findFileSignalManager.connectSignal(this._findFileWindow, 'close', () => {
            this._findFileWindow.response(Gtk.ResponseType.CANCEL);
        });
        this._findFileSignalManager.connectSignal(this._findFileWindow, 'response', (actor, retval) => {
            if (retval == Gtk.ResponseType.CANCEL) {
                this.unselectAll();
            }
            this._findFileSignalManager.disconnectAllSignals();
            this._findFileWindow.destroy();
            this._findFileWindow = null;
        });
    }

    scanForFiles(text, setselected) {
        let found = [];
        if (text && (text != '')) {
            found = this._fileList.filter(f => f.fileName.toLowerCase().includes(text.toLowerCase()) || f._label.get_text().toLowerCase().includes(text.toLowerCase()));
        }
        if (found.length != 0) {
            if (setselected) {
                this.unselectAll();
                found.map(f => f.setSelected());
            }
            return true;
        } else {
            return false;
        }
    }

    _createDesktopBackgroundMenu() {
        this._menu = DesktopIconsUtil.createDesktopMenu();
        let newFolder = new Gtk.MenuItem({label: _('New Folder')});
        newFolder.connect('activate', () => this.doNewFolder());
        this._menu.add(newFolder);

        let newBox = new Gtk.MenuItem({label: 'Nueva caja aquí'});
        newBox.connect('activate', () => this.createBoxAtClick());
        this._menu.add(newBox);

        const widgetItem = new Gtk.MenuItem({label: 'Nuevo widget aquí'});
        const widgetMenu = new Gtk.Menu();
        for (let [etiqueta, tipo, cols, rows] of [
            ['Reloj', 'reloj', 4, 2],
            ['Clima', 'clima', 2, 2],
            ['Pizarra de notas', 'pizarra', 5, 4],
        ]) {
            const opcion = new Gtk.MenuItem({label: etiqueta});
            opcion.connect('activate', () => this.createWidgetAtClick(tipo, cols, rows));
            widgetMenu.add(opcion);
        }
        widgetItem.set_submenu(widgetMenu);
        this._menu.add(widgetItem);

        // El cursor y los temas de iconos son ajustes del sistema: mejor
        // llevar a la herramienta de Zorin que duplicarla aqui a medias.
        let apariencia = new Gtk.MenuItem({label: 'Cambiar aspecto del sistema...'});
        apariencia.connect('activate', () => this._openAppearanceSettings());
        this._menu.add(apariencia);

        this._newDocumentItem = new Gtk.MenuItem({label: _('New Document')});
        this._menu.add(this._newDocumentItem);

        this._menu.add(new Gtk.SeparatorMenuItem());

        this._pasteMenuItem = new Gtk.MenuItem({label: _('Paste')});
        this._pasteMenuItem.connect('activate', () => this._doPaste());
        this._menu.add(this._pasteMenuItem);

        this._undoMenuItem = new Gtk.MenuItem({label: _('Undo')});
        this._undoMenuItem.connect('activate', () => this._doUndo());
        this._menu.add(this._undoMenuItem);

        this._redoMenuItem = new Gtk.MenuItem({label: _('Redo')});
        this._redoMenuItem.connect('activate', () => this._doRedo());
        this._menu.add(this._redoMenuItem);

        this._menu.add(new Gtk.SeparatorMenuItem());

        let selectAll = new Gtk.MenuItem({label: _('Select All')});
        selectAll.connect('activate', () => this._selectAll());
        this._menu.add(selectAll);

        this._addSortingMenu();

        this._menu.add(new Gtk.SeparatorMenuItem());

        this._showDesktopInFilesMenuItem = new Gtk.MenuItem({label: _('Show Desktop in Files')});
        this._showDesktopInFilesMenuItem.connect('activate', () => this._onOpenDesktopInFilesClicked());
        this._menu.add(this._showDesktopInFilesMenuItem);

        this._openTerminalMenuItem = new Gtk.MenuItem({label: _('Open in Terminal')});
        this._openTerminalMenuItem.connect('activate', () => this._onOpenTerminalClicked());
        this._menu.add(this._openTerminalMenuItem);

        this._menu.add(new Gtk.SeparatorMenuItem());

        const fondosItem = new Gtk.MenuItem({label: 'Fondos de pantalla…'});
        fondosItem.connect('activate', () => this.abrirFondos());
        this._menu.add(fondosItem);

        const appItem = new Gtk.MenuItem({label: 'Cajas de Escritorio…'});
        appItem.connect('activate', () => this.abrirConfiguracion('cajas'));
        this._menu.add(appItem);

        this._changeBackgroundMenuItem = new Gtk.MenuItem({label: _('Change Background…')});
        this._changeBackgroundMenuItem.connect('activate', () => {
            const desktopFile = GioUnix.DesktopAppInfo.new('gnome-background-panel.desktop');
            const context = Gdk.Display.get_default().get_app_launch_context();
            context.set_timestamp(Gtk.get_current_event_time());
            desktopFile.launch([], context);
        });
        this._menu.add(this._changeBackgroundMenuItem);

        this._menu.add(new Gtk.SeparatorMenuItem());

        this._displaySettingsMenuItem = new Gtk.MenuItem({label: _('Display Settings')});
        this._displaySettingsMenuItem.connect('activate', () => {
            const desktopFile = GioUnix.DesktopAppInfo.new('gnome-display-panel.desktop');
            const context = Gdk.Display.get_default().get_app_launch_context();
            context.set_timestamp(Gtk.get_current_event_time());
            desktopFile.launch([], context);
        });
        this._menu.add(this._displaySettingsMenuItem);

        this._settingsMenuItem = new Gtk.MenuItem({label: _('Settings')});
        this._settingsMenuItem.connect('activate', () => {
            const desktopFile = GioUnix.DesktopAppInfo.new('org.gnome.Settings.desktop');
            const context = Gdk.Display.get_default().get_app_launch_context();
            context.set_timestamp(Gtk.get_current_event_time());
            desktopFile.launch([], context);
        });
        this._menu.add(this._settingsMenuItem);

        this._menu.show_all();
    }

    _selectAll() {
        for (let fileItem of this._fileList) {
            if (fileItem.isAllSelectable) {
                fileItem.setSelected();
            }
        }
    }

    _onOpenDesktopInFilesClicked() {
        const context = Gdk.Display.get_default().get_app_launch_context();
        context.set_timestamp(Gtk.get_current_event_time());
        Gio.AppInfo.launch_default_for_uri_async(this._desktopDir.get_uri(),
            context, null,
            (source, result) => {
                try {
                    Gio.AppInfo.launch_default_for_uri_finish(result);
                } catch (e) {
                    console.log(`Error opening Desktop in Files: ${e.message}`);
                }
            }
        );
    }

    _onOpenTerminalClicked() {
        let desktopPath = this._desktopDir.get_path();
        DesktopIconsUtil.launchTerminal(desktopPath, null);
    }

    async _pasteFromClipboard() {
        // Only paste if this clipboard read is the one that took effect; a newer
        // read superseding it must not trigger a duplicate paste.
        if (await this._updateClipBoard()) {
            this._doPaste();
        }
    }

    _doPaste() {
        if (this._clipboardFiles === null) {
            return;
        }

        let desktopDir = this._desktopDir.get_uri();
        if (this._isCut) {
            DBusUtils.RemoteFileOperations.MoveURIsRemote(this._clipboardFiles, desktopDir);
        } else {
            DBusUtils.RemoteFileOperations.CopyURIsRemote(this._clipboardFiles, desktopDir);
        }
    }

    _parseClipboardText(text) {
        if (text === null) {
            return [false, false, null];
        }

        let lines = text.split('\n');
        let [mime, action, ...files] = lines;

        if (mime != 'x-special/nautilus-clipboard') {
            return [false, false, null];
        }
        if (!['copy', 'cut'].includes(action)) {
            return [false, false, null];
        }
        let isCut = action == 'cut';

        /* Last line is empty due to the split */
        if (files.length <= 1) {
            return [false, false, null];
        }
        /* Remove last line */
        files.pop();

        return [true, isCut, files];
    }

    onMotion(x, y) {
        if (this.rubberBand) {
            this.x1 = Math.min(x, this.rubberBandInitX);
            this.x2 = Math.max(x, this.rubberBandInitX);
            this.y1 = Math.min(y, this.rubberBandInitY);
            this.y2 = Math.max(y, this.rubberBandInitY);
            this.selectionRectangle = new Gdk.Rectangle({'x': this.x1, 'y': this.y1, 'width': this.x2 - this.x1, 'height': this.y2 - this.y1});
            for (let grid of this._desktops) {
                grid.queue_draw();
            }
            for (let item of this._fileList) {
                let labelintersect = item.labelRectangle.intersect(this.selectionRectangle)[0];
                let iconintersect = item.iconRectangle.intersect(this.selectionRectangle)[0];
                if (labelintersect || iconintersect) {
                    item.setSelected();
                    item.touchedByRubberband = true;
                } else if (item.touchedByRubberband) {
                    item.unsetSelected();
                }
            }
        }
        return false;
    }

    onReleaseButton() {
        if (this.rubberBand) {
            this.rubberBand = false;
            this.selectionRectangle = null;
        }
        for (let grid of this._desktops) {
            grid.queue_draw();
        }
        return false;
    }

    _startRubberband(x, y) {
        this.rubberBandInitX = x;
        this.rubberBandInitY = y;
        this.rubberBand = true;
        for (let item of this._fileList) {
            item.touchedByRubberband = false;
        }
    }

    selected(fileItem, action) {
        switch (action) {
        case Enums.Selection.ALONE:
            if (!fileItem.isSelected) {
                for (let item of this._fileList) {
                    if (item === fileItem) {
                        item.setSelected();
                    } else {
                        item.unsetSelected();
                    }
                }
            }
            break;
        case Enums.Selection.WITH_SHIFT:
            fileItem.toggleSelected();
            break;
        case Enums.Selection.RIGHT_BUTTON:
            if (!fileItem.isSelected) {
                for (let item of this._fileList) {
                    if (item === fileItem) {
                        item.setSelected();
                    } else {
                        item.unsetSelected();
                    }
                }
            }
            break;
        case Enums.Selection.ENTER:
            if (this.rubberBand) {
                fileItem.setSelected();
            }
            break;
        case Enums.Selection.RELEASE:
            for (let item of this._fileList) {
                if (item === fileItem) {
                    item.setSelected();
                } else {
                    item.unsetSelected();
                }
            }
            break;
        }
    }

    _removeAllFilesFromGrids() {
        for (let fileItem of this._fileList) {
            fileItem.removeFromGrid(true);
        }
        this._fileList = [];
    }

    async _updateDesktop() {
        if (this._readingDesktopFiles) {
            // just notify that the files changed while being read from the disk.
            this._desktopFilesChanged = true;
            if (this._desktopEnumerateCancellable && !this._forceDraw) {
                this._desktopEnumerateCancellable.cancel();
                this._desktopEnumerateCancellable = null;
            }
            return;
        }

        this._readingDesktopFiles = true;
        this._forceDraw = false;
        this._lastDesktopUpdateRequest = GLib.get_monotonic_time();
        let fileList = [];
        /* eslint-disable no-await-in-loop */
        while (true) {
            this._desktopFilesChanged = false;
            if (!this._desktopDir.query_exists(null)) {
                fileList = [];
                break;
            }
            fileList = await this._doReadAsync();
            if (this._forcedExit) {
                return;
            }
            if (fileList !== null) {
                if (!this._desktopFilesChanged) {
                    break;
                }
                if (this._forceDraw) {
                    this._drawDesktop(fileList);
                    this._lastDesktopUpdateRequest = GLib.get_monotonic_time();
                } else {
                    // Destroy the unused FileItems to prevent memory leak
                    for (let item of fileList) {
                        item._onDestroy();
                    }
                }
            }
            await DesktopIconsUtil.waitDelayMs(500);
            if ((GLib.get_monotonic_time() - this._lastDesktopUpdateRequest) > 1000000) {
                this._forceDraw = true;
            } else {
                this._forceDraw = false;
            }
        }
        this._readingDesktopFiles = false;
        this._forceDraw = false;
        this._drawDesktop(fileList);
    }

    _doReadAsync() {
        if (this._desktopEnumerateCancellable) {
            this._desktopEnumerateCancellable.cancel();
        }
        this._desktopEnumerateCancellable = new Gio.Cancellable();
        return new Promise((resolve, reject) => {
            this._desktopDir.enumerate_children_async(
                Enums.DEFAULT_ATTRIBUTES,
                Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_DEFAULT,
                this._desktopEnumerateCancellable,
                (source, result) => {
                    this._desktopEnumerateCancellable = null;
                    try {
                        let fileEnum = source.enumerate_children_finish(result);
                        if (this._desktopFilesChanged && !this._forceDraw) {
                            resolve(null);
                            return;
                        }
                        let fileList = [];
                        for (let [newFolder, extras] of DesktopIconsUtil.getExtraFolders()) {
                            try {
                                fileList.push(new FileItem.FileItem(this,
                                    newFolder,
                                    newFolder.query_info(Enums.DEFAULT_ATTRIBUTES, Gio.FileQueryInfoFlags.NONE, null),
                                    extras,
                                    null));
                            } catch (e) {
                                print(`Failed with ${e.message} while adding extra folder ${newFolder.get_uri()}\n${e.stack}`);
                            }
                        }
                        let info;
                        while ((info = fileEnum.next_file(null))) {
                            let fileItem = new FileItem.FileItem(this,
                                fileEnum.get_child(info),
                                info,
                                Enums.FileType.NONE,
                                null);
                            if (fileItem.isHidden && !this._showHidden) {
                                /* if there are hidden files in the desktop and the user doesn't want to
                                    show them, remove the coordinates. This ensures that if the user enables
                                    showing them, they won't fight with other icons for the same place
                                */
                                if (fileItem.savedCoordinates) {
                                    // only overwrite them if needed
                                    fileItem.savedCoordinates = null;
                                }
                                fileItem._onDestroy();
                                continue;
                            }
                            fileList.push(fileItem);
                            if (fileItem.dropCoordinates == null) {
                                let basename = fileItem.file.get_basename();
                                if (basename in this._pendingDropFiles) {
                                    fileItem.dropCoordinates = this._pendingDropFiles[basename];
                                    delete this._pendingDropFiles[basename];
                                }
                            }
                        }
                        for (let [newFolder, extras, volume] of DesktopIconsUtil.getMounts(this._volumeMonitor)) {
                            try {
                                fileList.push(new FileItem.FileItem(this,
                                    newFolder,
                                    newFolder.query_info(Enums.DEFAULT_ATTRIBUTES, Gio.FileQueryInfoFlags.NONE, null),
                                    extras,
                                    volume));
                            } catch (e) {
                                print(`Failed with ${e} while adding volume ${newFolder}`);
                            }
                        }
                        resolve(fileList);
                        return;
                    } catch (e) {
                        resolve(null);
                    }
                }
            );
        });
    }

    _drawDesktop(fileList) {
        // Clear stacking data that references items about to be destroyed
        this._allFileList = null;
        this.stackInitialCoordinates = null;
        this._selectedFiles = this.getCurrentSelection(true);
        if (this._renameWindow) {
            // disconnect the popup from the fileItem to avoid it being
            // destroyed when the fileItem is removed from the desktop
            this._renameWindow.updateFileItem(null);
        }
        this._removeAllFilesFromGrids();
        this._fileList = fileList;
        // Select the files that were selected before the repaint
        if (this._selectedFiles) {
            for (let fileItem of fileList) {
                if (this._selectedFiles.includes(fileItem.uri)) {
                    fileItem.setSelected();
                }
            }
        }
        if (this._renameWindow) {
            // assign the popover to the new fileItem
            let file = fileList.filter(f => f.fileName == this._renamingFile)[0];
            if (file) {
                file.setRenamePopup(this._renameWindow);
            } else {
                this._renameWindow.closeWindow();
            }
        }
        this._placeAllFilesOnGrids();
        this.fileItemMenu.refreshedIcons();
        this._selectedFiles = null;
        this._reapplyHidden();
        this._debugLayout();
    }

    _placeAllFilesOnGrids(redisplay = false) {
        this.keepStacked = Prefs.desktopSettings.get_boolean('keep-stacked');
        this.keepArranged = Prefs.desktopSettings.get_boolean('keep-arranged');
        this.sortSpecialFolders = Prefs.desktopSettings.get_boolean('sort-special-folders');
        if (this.boxStore.hasBoxes) {
            this._addFilesToDesktop(this._fileList, Enums.StoredCoordinates.PRESERVE);
        } else if (this.keepStacked) {
            this.doStacks(redisplay);
        } else if (this.keepArranged) {
            this.doSorts();
        } else {
            this._addFilesToDesktop(this._fileList, Enums.StoredCoordinates.PRESERVE);
        }
    }

    _addFilesToDesktop(fileList, storeMode) {
        if (this._desktops.length == 0) {
            return;
        }
        let outOfDesktops = [];
        let notAssignedYet = [];

        fileList = this._applyBoxes(fileList);

        // Los iconos de una caja los coloca su caja, en el orden en que vienen:
        // sus coordenadas guardadas no pintan nada ahi, y respetarlas rompia el
        // orden pedido en el menu de la caja. Lo que no cabe no sale fuera:
        // se queda en la caja, al alcance de su barra de scroll.
        const sueltos = [];
        const porCaja = new Map();
        for (let fileItem of fileList) {
            if (!fileItem.boxId) {
                fileItem.setIconSizeOverride(null);
                sueltos.push(fileItem);
                continue;
            }
            if (!porCaja.has(fileItem.boxId)) {
                porCaja.set(fileItem.boxId, []);
            }
            porCaja.get(fileItem.boxId).push(fileItem);
        }
        for (let [boxId, items] of porCaja) {
            const box = this.boxStore.getBox(boxId);
            const desktop = this._desktops.find(d => d.monitorIndex === box.monitor) || this._desktops[0];
            const layer = desktop.boxLayer;
            layer.setContent(boxId, items.length);
            const tamano = box.iconSize ? Enums.ICON_SIZE[box.iconSize] : null;
            for (let fileItem of items) {
                fileItem.setIconSizeOverride(tamano);
            }
            const desde = layer.scrollOf(box) * Math.max(1, box.cols);
            const visibles = items.slice(desde, desde + layer.capacityOf(box));
            for (let fileItem of items) {
                if (!visibles.includes(fileItem)) {
                    fileItem.removeFromGrid(false);
                }
            }
            for (let fileItem of visibles) {
                let [itemX, itemY] = fileItem.savedCoordinates ||
                    [desktop.gridGlobalRectangle.x, desktop.gridGlobalRectangle.y];
                desktop.addFileItemCloseTo(fileItem, itemX, itemY, storeMode);
            }
        }
        fileList = sueltos;

        // First, add those icons that fit in the current desktops
        for (let fileItem of fileList) {
            if (fileItem.savedCoordinates == null) {
                notAssignedYet.push(fileItem);
                continue;
            }
            if (fileItem.dropCoordinates != null) {
                fileItem.dropCoordinates = null;
            }
            let [itemX, itemY] = fileItem.savedCoordinates;
            let addedToDesktop = false;
            for (let desktop of this._desktops) {
                if (desktop.getDistance(itemX, itemY) == 0) {
                    addedToDesktop = true;
                    desktop.addFileItemCloseTo(fileItem, itemX, itemY, storeMode);
                    break;
                }
            }
            if (!addedToDesktop) {
                outOfDesktops.push(fileItem);
            }
        }
        // Now, assign those icons that are outside the current desktops,
        // but have assigned coordinates
        for (let fileItem of outOfDesktops) {
            let minDistance = -1;
            let [itemX, itemY] = fileItem.savedCoordinates;
            let newDesktop = null;
            for (let desktop of this._desktops) {
                let distance = desktop.getDistance(itemX, itemY);
                if (distance == -1) {
                    continue;
                }
                if ((minDistance == -1) || (distance < minDistance)) {
                    minDistance = distance;
                    newDesktop = desktop;
                }
            }
            if (newDesktop == null) {
                print('Not enough space to add icons');
                break;
            } else {
                newDesktop.addFileItemCloseTo(fileItem, itemX, itemY, storeMode);
            }
        }
        // Finally, assign those icons that still don't have coordinates
        for (let fileItem of notAssignedYet) {
            let x, y;
            if (fileItem.dropCoordinates == null) {
                if (this._primaryScreen !== null) {
                    x = this._primaryScreen.x;
                    y = this._primaryScreen.y;
                } else {
                    x = 0;
                    y = 0;
                }
                storeMode = Enums.StoredCoordinates.ASSIGN;
            } else {
                [x, y] = fileItem.dropCoordinates;
                fileItem.dropCoordinates = null;
                storeMode = Enums.StoredCoordinates.OVERWRITE;
            }
            // try first in the designated desktop
            let assigned = false;
            for (let desktop of this._desktops) {
                if (desktop.getDistance(x, y) == 0) {
                    desktop.addFileItemCloseTo(fileItem, x, y, storeMode);
                    assigned = true;
                    break;
                }
            }
            if (assigned) {
                continue;
            }
            // if there is no space in the designated desktop, try in another
            for (let desktop of this._desktops) {
                if (desktop.getDistance(x, y) != -1) {
                    desktop.addFileItemCloseTo(fileItem, x, y, storeMode);
                    break;
                }
            }
        }
    }

    /* Marca cada icono con la caja que le toca y deja fuera del escritorio
     * los que pertenecen a una caja plegada.
     */
    _applyBoxes(fileList) {
        if (!this.boxStore.hasBoxes) {
            for (let fileItem of fileList) {
                fileItem.boxId = null;
            }
            return fileList;
        }
        const visible = [];
        for (let fileItem of fileList) {
            const boxId = this.boxStore.boxIdFor(fileItem);
            fileItem.boxId = boxId;
            const box = boxId ? this.boxStore.getBox(boxId) : null;
            if (box && box.plegada) {
                fileItem.removeFromGrid(false);
                continue;
            }
            visible.push(fileItem);
        }
        this._growBoxesToFit();
        return this._sortInsideBoxes(visible);
    }

    /* Los iconos de una caja con orden definido se colocan ya ordenados: la
     * caja los reparte por orden de llegada, asi que basta con ordenar la
     * lista antes de repartir. Los sueltos no se tocan.
     */
    _sortInsideBoxes(fileList) {
        const ordenadas = this.boxStore.boxes.filter(b => b.orden);
        if (!ordenadas.length) {
            return fileList;
        }
        const criterios = {
            nombre: (a, b) => this._compareNames(a, b),
            tipo: (a, b) => {
                const ta = a.isDirectory ? '' : (a.attributeContentType || '');
                const tb = b.isDirectory ? '' : (b.attributeContentType || '');
                return ta === tb ? this._compareNames(a, b) : ta.localeCompare(tb);
            },
            fecha: (a, b) => (b.modifiedTime || 0) - (a.modifiedTime || 0),
            tamano: (a, b) => (b.fileSize || 0) - (a.fileSize || 0),
        };
        const grupos = {};
        const resto = [];
        for (let fileItem of fileList) {
            const box = fileItem.boxId ? this.boxStore.getBox(fileItem.boxId) : null;
            if (box && box.orden && criterios[box.orden]) {
                if (!grupos[box.id]) {
                    grupos[box.id] = [];
                }
                grupos[box.id].push(fileItem);
            } else {
                resto.push(fileItem);
            }
        }
        const ordenado = [];
        for (let boxId of Object.keys(grupos)) {
            const box = this.boxStore.getBox(boxId);
            grupos[boxId].sort(criterios[box.orden]);
            ordenado.push(...grupos[boxId]);
        }
        return ordenado.concat(resto);
    }

    _compareNames(a, b) {
        return a._label.get_text().localeCompare(b._label.get_text(),
            {sensitivity: 'accent', numeric: 'true', localeMatcher: 'lookup'});
    }

    /* Cuantos iconos del escritorio encajarian con estas reglas. Alimenta el
     * contador en vivo del dialogo de reglas.
     */
    countMatchingRules(reglas, boxId) {
        const falsa = {id: boxId || '', reglas};
        let total = 0;
        for (let fileItem of this._fileList) {
            if (this.boxStore.matchesRules(falsa, fileItem)) {
                total++;
            }
        }
        return total;
    }

    /* Antes de repartir iconos, agranda cada caja hasta que quepan los suyos.
     * Se cuenta sobre todo el escritorio, no solo sobre los iconos que se
     * estan recolocando ahora.
     */
    _growBoxesToFit() {
        const cuentas = {};
        for (let fileItem of this._fileList) {
            const boxId = this.boxStore.boxIdFor(fileItem);
            fileItem.boxId = boxId;
            if (boxId) {
                cuentas[boxId] = (cuentas[boxId] || 0) + 1;
            }
        }
        for (let box of this.boxStore.boxes) {
            const grid = this._desktops.find(d => d.monitorIndex === box.monitor);
            if (!grid) {
                continue;
            }
            grid.boxLayer.ensureCapacity(box, cuentas[box.id] || 0);
            grid.boxLayer.setCount(box.id, cuentas[box.id] || 0);
            grid.boxLayer.setContent(box.id, cuentas[box.id] || 0);
        }
    }

    /* Los monitores que existen ahora mismo, por su indice. */
    get monitorIndexes() {
        return this._desktops.map(d => d.monitorIndex);
    }

    /* El grid cuyo monitor contiene unas coordenadas globales, o null. */
    gridAtGlobal(X, Y) {
        return this._desktops.find(d => d.containsGlobal(X, Y)) || null;
    }

    /* Lleva una caja a otra pantalla, al primer hueco libre que haya. */
    moveBoxToMonitor(boxId, monitorIndex) {
        const box = this.boxStore.getBox(boxId);
        const grid = this._desktops.find(d => d.monitorIndex === monitorIndex);
        if (!box || !grid || box.monitor === monitorIndex) {
            return;
        }
        const hueco = grid.boxLayer.findSpotFor(box, box.col, box.row);
        if (!hueco) {
            new ShowErrorPopup.ShowErrorPopup(
                `No cabe en la pantalla ${monitorIndex + 1}`,
                'Haz sitio moviendo o plegando alguna caja de esa pantalla.',
                false);
            return;
        }
        this.boxStore.updateBox(boxId, Object.assign({monitor: monitorIndex}, hueco));
        this.boxStore.flush();
        this.relayoutForBoxes();
    }

    /* Tras un reinicio, un cambio de resolucion o desconectar una pantalla,
     * una caja puede quedar apuntando a un monitor que ya no existe o salirse
     * de la rejilla. Sin esto la caja no se dibuja en ninguna parte y sus
     * iconos desaparecen del escritorio, sin forma de recuperarlos: se la
     * devuelve a una pantalla valida y se recorta su geometria.
     */
    _reattachBoxesToMonitors() {
        if (this._desktops.length === 0 || !this.boxStore.hasBoxes) {
            return;
        }
        const validos = this.monitorIndexes;
        // _primaryIndex indexa la lista de escritorios, no el numero de
        // monitor: hay que pasar por el grid para no confundirlos.
        const primario = this._desktops[this._primaryIndex] || this._desktops[0];
        const destino = primario.monitorIndex;
        let cambiado = false;
        for (let box of this.boxStore.boxes) {
            const monitor = validos.includes(box.monitor) ? box.monitor : destino;
            const grid = this._desktops.find(d => d.monitorIndex === monitor);
            if (!grid) {
                continue;
            }
            const m = grid.metrics;
            const cols = Math.max(BoxStore.MIN_COLS, Math.min(box.cols, m.maxColumns));
            const rows = Math.max(BoxStore.MIN_ROWS, Math.min(box.rows, m.maxRows));
            const col = Math.max(0, Math.min(box.col, m.maxColumns - cols));
            const row = Math.max(0, Math.min(box.row, m.maxRows - rows));
            if (monitor === box.monitor && cols === box.cols && rows === box.rows &&
                col === box.col && row === box.row) {
                continue;
            }
            this.boxStore.updateBox(box.id, {monitor, col, row, cols, rows});
            cambiado = true;
        }
        if (cambiado) {
            this.boxStore.flush();
        }
    }

    /* Abre Zorin Appearance; si no estuviera, los ajustes de GNOME. */
    _openAppearanceSettings() {
        const candidatos = ['zorin-appearance.desktop', 'org.gnome.tweaks.desktop'];
        for (let id of candidatos) {
            const app = GioUnix.DesktopAppInfo.new(id);
            if (app) {
                app.launch([], Gdk.Display.get_default().get_app_launch_context());
                return;
            }
        }
        print('No se encontro ninguna herramienta de apariencia');
    }

    /* Doble clic en el fondo: esconde iconos y cajas para dejar el escritorio
     * limpio, y los devuelve con otro doble clic.
     */
    toggleDesktopVisibility() {
        this._escritorioOculto = !this._escritorioOculto;
        for (let fileItem of this._fileList) {
            if (this._escritorioOculto) {
                fileItem.container.hide();
            } else {
                fileItem.container.show();
            }
        }
        for (let desktop of this._desktops) {
            desktop.boxLayer.setHidden(this._escritorioOculto);
            desktop.queue_draw();
        }
    }

    _debugLayout() {
        if (GLib.getenv('CAJAS_DEBUG_LAYOUT') !== '1') {
            return;
        }
        print('--- colocacion de iconos ---');
        for (let desktop of this._desktops) {
            print(desktop.dumpLayout());
        }
        const colocados = new Set();
        for (let desktop of this._desktops) {
            for (let uri of Object.keys(desktop._fileItems)) {
                colocados.add(uri);
            }
        }
        const ocultos = this._fileList.filter(f => !colocados.has(f.uri));
        print(`sin colocar (plegadas o fuera del scroll): ${ocultos.length ? ocultos.map(f => f.fileName).join(', ') : 'ninguno'}`);
        print('--- fin ---');
    }

    /* Recoloca todos los iconos tras crear, mover, plegar o borrar una caja. */
    relayoutForBoxes() {
        for (let fileItem of this._fileList) {
            fileItem.removeFromGrid(false);
        }
        this._addFilesToDesktop(this._fileList, Enums.StoredCoordinates.PRESERVE);
        this._reapplyHidden();
        for (let desktop of this._desktops) {
            desktop.queue_draw();
        }
    }

    _reapplyHidden() {
        if (!this._escritorioOculto) {
            return;
        }
        for (let fileItem of this._fileList) {
            fileItem.container.hide();
        }
        for (let desktop of this._desktops) {
            desktop.boxLayer.setHidden(true);
        }
    }

    /* Quita las asignaciones manuales de una caja: sus iconos vuelven al
     * escritorio libre (salvo los que sigan encajando por reglas).
     */
    releaseIconsFromBox(boxId) {
        for (let fileItem of this._fileList) {
            if (this.boxStore.getAssignment(fileItem.uri) === boxId) {
                this.boxStore.setAssignment(fileItem.uri, BoxStore.LIBRE);
            }
        }
        this.relayoutForBoxes();
    }

    /* Crea una caja o un widget en la celda donde se hizo el ultimo clic
     * derecho. Si ahi no cabe, busca el hueco libre mas cercano antes que
     * nacer encima de otra caja.
     */
    _crearEnClick(props, anchoDeseado, altoDeseado) {
        const grid = this._clickGrid || this._desktops[0];
        if (!grid) {
            return null;
        }
        const [localX, localY] = grid.coordinatesGlobalToLocal(this._clickX, this._clickY);
        const [col, row] = grid.boxLayer.cellAt(localX, localY);
        return this._crearEnGrid(grid, props, anchoDeseado, altoDeseado, col, row);
    }

    _crearEnGrid(grid, props, anchoDeseado, altoDeseado, col, row) {
        if (!grid) {
            return null;
        }
        const m = grid.metrics;
        const cols = Math.min(anchoDeseado, Math.max(BoxStore.MIN_COLS, m.maxColumns - col));
        const rows = Math.min(altoDeseado, Math.max(BoxStore.MIN_ROWS, m.maxRows - row));
        const hueco = grid.boxLayer.findSpotFor({id: null, cols, rows, plegada: false}, col, row);
        if (!hueco) {
            new ShowErrorPopup.ShowErrorPopup(
                'No queda sitio en el escritorio',
                'Haz sitio moviendo o plegando alguna de las cajas que ya hay.',
                false);
            return null;
        }
        const box = this.boxStore.addBox(Object.assign({
            monitor: grid.monitorIndex,
        }, props, hueco));
        this.boxStore.flush();
        this.relayoutForBoxes();
        return {box, grid};
    }

    createBoxAtClick() {
        const creada = this._crearEnClick({nombre: 'Caja nueva'}, 4, 4);
        if (creada) {
            creada.grid.boxLayer._askName(creada.box);
        }
    }

    /* Los widgets nacen con su tamaño tipico: el reloj apaisado, el clima
     * cuadrado y la pizarra con espacio para varias notas. Desde ahi se
     * redimensionan como cualquier caja.
     */
    _propsWidget(tipo) {
        const nombres = {reloj: 'Reloj', clima: 'Clima', pizarra: 'Pizarra'};
        return {
            nombre: nombres[tipo] || 'Widget',
            tipo,
            // El widget no crece solo: su tamaño es cosa tuya.
            tamanoManual: true,
        };
    }

    createWidgetAtClick(tipo, cols, rows) {
        const creada = this._crearEnClick(this._propsWidget(tipo), cols, rows);
        if (!creada) {
            return;
        }
        creada.grid.boxLayer._armarTick();
        if (tipo === 'clima') {
            // Sin ciudad no hay nada que pintar: se pregunta al crearlo.
            creada.grid.boxLayer._askCiudad(creada.box);
        }
    }

    /* ------------------------------ fondos ------------------------------ */

    /* ------------------------ la aplicacion ----------------------------- */

    /* La ventana de ajustes, en la seccion que se pida. Es una sola: volver a
     * pedirla la trae al frente en vez de abrir otra.
     */
    abrirConfiguracion(seccion = null) {
        if (!this._app) {
            this._app = new AppWindow.AppWindow(this);
        }
        this._app.present(seccion);
        return this._app;
    }

    /* La usa boxLayer para que sus dialogos salgan sobre la ventana de la
     * aplicacion cuando esta abierta, y no detras del escritorio.
     */
    get ventanaApp() {
        return this._app ? this._app.window : null;
    }

    alCerrarseLaApp() {
        this._app = null;
    }

    abrirFondos() {
        this.abrirConfiguracion('fondos');
    }

    get codePath() {
        return this._codePath;
    }

    gridDeMonitor(indice) {
        return this._desktops.find(d => d.monitorIndex === indice) || this._desktops[0] || null;
    }

    repintarMonitor(indice) {
        const grid = this.gridDeMonitor(indice);
        if (grid) {
            grid.queue_draw();
        }
    }

    /* Cuantos iconos del escritorio han caido en esta caja. */
    iconosEnCaja(boxId) {
        return this._fileList.filter(f => f.boxId === boxId).length;
    }

    /* Crear desde la ventana: no hay clic al que agarrarse, asi que la caja
     * nace en el primer hueco libre de la pantalla primaria.
     */
    crearCajaDesdeApp(props, cols, rows) {
        const grid = this._desktops[this._primaryIndex] || this._desktops[0];
        const creada = this._crearEnGrid(grid, props, cols, rows, 0, 0);
        return creada ? creada.box : null;
    }

    crearWidgetDesdeApp(tipo, cols, rows) {
        const grid = this._desktops[this._primaryIndex] || this._desktops[0];
        const creada = this._crearEnGrid(grid, this._propsWidget(tipo), cols, rows, 0, 0);
        if (!creada) {
            return null;
        }
        creada.grid.boxLayer._armarTick();
        return creada.box;
    }

    /* Pone una imagen del escritorio como fondo de pantalla. */
    ponerComoFondo(ruta) {
        if (this.fondos.ponerFondo(ruta)) {
            return;
        }
        new ShowErrorPopup.ShowErrorPopup(
            'No se pudo poner como fondo',
            `GNOME no aceptó ${GLib.path_get_basename(ruta)} como fondo de pantalla.`,
            false);
    }

    /* La rotacion se comprueba cada minuto contra el reloj: asi un rato con el
     * equipo apagado no reinicia la cuenta ni dispara diez cambios seguidos.
     */
    _programarRotacionFondo() {
        if (this._rotacionID) {
            return;
        }
        this._rotacionID = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 60, () => {
            if (this.fondos.tocaRotar()) {
                this.fondos.rotar();
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    /* ------------------------------ clima ------------------------------- */

    get _widgetsClima() {
        return this.boxStore.boxes.filter(b => b.tipo === 'clima');
    }

    /* Refresca un widget de clima, o todos si no se da ninguno. */
    actualizarClima(boxId = null) {
        const widgets = boxId
            ? this._widgetsClima.filter(b => b.id === boxId)
            : this._widgetsClima;
        for (let box of widgets) {
            const conf = box.conf || {};
            if (!conf.lat || !conf.lon) {
                continue;
            }
            this.clima.consultar(conf.lat, conf.lon, (error, dato) => {
                if (error) {
                    print(`Cajas: no se pudo consultar el clima: ${error}`);
                    // Se queda la ultima lectura, marcada para que se note.
                    if (conf.ultimo) {
                        this.boxStore.updateBox(box.id, {
                            conf: {ultimo: Object.assign({}, conf.ultimo, {caducado: true})},
                        });
                        this._repintarWidget(box.id);
                    }
                    return;
                }
                this.boxStore.updateBox(box.id, {conf: {ultimo: dato}});
                this._repintarWidget(box.id);
            });
        }
    }

    _cerrarApp() {
        if (this._app) {
            this._app.window.destroy();
            this._app = null;
        }
    }

    _pararFondos() {
        if (this._rotacionID) {
            GLib.source_remove(this._rotacionID);
            this._rotacionID = 0;
        }
        this.fondos.destroy();
    }

    _pararClima() {
        for (let campo of ['_climaInicialID', '_climaID']) {
            if (this[campo]) {
                GLib.source_remove(this[campo]);
                this[campo] = 0;
            }
        }
        this.clima.destroy();
    }

    _repintarWidget(boxId) {
        const box = this.boxStore.getBox(boxId);
        if (!box) {
            return;
        }
        for (let desktop of this._desktops) {
            if (desktop.monitorIndex === box.monitor) {
                desktop.queue_draw();
            }
        }
    }

    /* Primera consulta poco despues de arrancar (no retrasar el inicio de
     * sesion) y luego cada media hora, que es lo que tarda en cambiar algo.
     */
    _programarClima() {
        if (this._climaInicialID || this._climaID) {
            return;
        }
        this._climaInicialID = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 5, () => {
            this._climaInicialID = 0;
            this.actualizarClima();
            return GLib.SOURCE_REMOVE;
        });
        this._climaID = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 1800, () => {
            this.actualizarClima();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _updateWritableByOthers() {
        let info = this._desktopDir.query_info(Gio.FILE_ATTRIBUTE_UNIX_MODE,
            Gio.FileQueryInfoFlags.NONE,
            null);
        this.unixMode = info.get_attribute_uint32(Gio.FILE_ATTRIBUTE_UNIX_MODE);
        let writableByOthers = (this.unixMode & Enums.S_IWOTH) != 0;
        if (writableByOthers != this.writableByOthers) {
            this.writableByOthers = writableByOthers;
            if (this.writableByOthers) {
                print('desktop-icons: Desktop is writable by others - will not allow launching any desktop files');
            }
            return true;
        } else {
            return false;
        }
    }

    _updateDesktopIfChanged(file, otherFile, eventType) {
        if (eventType == Gio.FileMonitorEvent.CHANGED) {
            // use only CHANGES_DONE_HINT
            return;
        }
        if (!this._showHidden && (file.get_basename()[0] == '.')) {
            // If the file is not visible, we don't need to refresh the desktop
            // Unless it is a hidden file being renamed to visible
            if (!otherFile || (otherFile.get_basename()[0] == '.')) {
                return;
            }
        }
        switch (eventType) {
        case Gio.FileMonitorEvent.MOVED_IN:
        case Gio.FileMonitorEvent.MOVED_CREATED:
            /* Remove the coordinates that could exist to avoid conflicts between
                   files that are already in the desktop and the new one
                 */
            try {
                let info = new Gio.FileInfo();
                info.set_attribute_string('metadata::nautilus-icon-position', '');
                file.set_attributes_from_info(info, Gio.FileQueryInfoFlags.NONE, null);
            } catch (e) {} // can happen if a file is created and deleted very fast
            break;
        case Gio.FileMonitorEvent.ATTRIBUTE_CHANGED:
            /* The desktop is what changed, and not a file inside it */
            if (file.get_uri() == this._desktopDir.get_uri()) {
                if (this._updateWritableByOthers()) {
                    this._updateDesktop().catch(e => {
                        print(`Exception while updating Desktop from Directory Monitor Attribute Change: ${e.message}\n${e.stack}`);
                    });
                }
                return;
            }
            break;
        }
        this._updateDesktop().catch(e => {
            print(`Exception while updating Desktop from Directory Monitor: ${e.message}\n${e.stack}`);
        });
    }

    _getClipboardText() {
        let selection = this.getCurrentSelection(true);
        if (selection) {
            return new GLib.Variant('as', selection);
        } else {
            return new GLib.Variant('as', []);
        }
    }

    /*
     * Due to a problem in the Clipboard API in Gtk3, it is not possible to do the CUT/COPY operation from
     * dynamic languages like Javascript, because one of the methods needed is marked as NOT INTROSPECTABLE
     *
     * https://discourse.gnome.org/t/missing-gtk-clipboard-set-with-data-in-gtk-3/6920
     *
     * The right solution is to migrate DING to Gtk4, where the whole API is available, but that is a very
     * big task, so in the meantime, we take advantage of the fact that the St API, in Gnome Shell, can put
     * binary contents in the clipboard, so we use DBus to notify that we want to do a CUT or a COPY operation,
     * passing the URIs as parameters, and delegate that to the DING Gnome Shell extension. This is easily done
     * with a GLib.SimpleAction.
     */
    doCopy() {
        DBusUtils.extensionControl.activate_action('doCopy', this._getClipboardText());
    }

    doCut() {
        DBusUtils.extensionControl.activate_action('doCut', this._getClipboardText());
    }

    doTrash() {
        const selection = this._fileList.filter(i => (i.isSelected || i.isKeyboardSelected) && !i.isSpecial).map(i =>
            i.file.get_uri());

        if (selection.length) {
            DBusUtils.RemoteFileOperations.TrashURIsRemote(selection);
        }
    }

    doDeletePermanently() {
        const toDelete = this._fileList.filter(i => (i.isSelected || i.isKeyboardSelected) && !i.isSpecial).map(i =>
            i.file.get_uri());

        if (!toDelete.length) {
            if (this._fileList.some(i => (i.isSelected || i.isKeyboardSelected) && i.isTrash)) {
                this.doEmptyTrash();
            }
            return;
        }

        DBusUtils.RemoteFileOperations.DeleteURIsRemote(toDelete);
    }

    doEmptyTrash(askConfirmation = true) {
        DBusUtils.RemoteFileOperations.EmptyTrashRemote(askConfirmation);
    }

    checkIfSpecialFilesAreSelected() {
        for (let item of this._fileList) {
            if (item.isSelected && item.isSpecial) {
                return true;
            }
        }
        return false;
    }

    checkIfDirectoryIsSelected() {
        for (let item of this._fileList) {
            if ((item.isSelected || item.isKeyboardSelected) && item.isDirectory) {
                return true;
            }
        }
        return false;
    }

    getCurrentSelection(getUri) {
        let listToTrash = [];
        for (let fileItem of this._fileList) {
            if ((fileItem.isSelected) || (fileItem.isKeyboardSelected)) {
                if (getUri) {
                    listToTrash.push(fileItem.file.get_uri());
                } else {
                    listToTrash.push(fileItem);
                }
            }
        }
        if (listToTrash.length != 0) {
            return listToTrash;
        } else {
            return null;
        }
    }

    getNumberOfSelectedItems() {
        let count = 0;
        for (let item of this._fileList) {
            if ((item.isSelected) || (item.isKeyboardSelected)) {
                count++;
            }
        }
        return count;
    }

    getFileItemFromURI(uri) {
        for (let item of this._fileList) {
            if (uri == item.uri) {
                return item;
            }
        }
        return null;
    }

    doRename(fileItem, allowReturnOnSameName) {
        if (!fileItem || !fileItem.canRename) {
            return;
        }
        this.unselectAll();
        if (!this._renameWindow) {
            this._renamingFile = fileItem.fileName;
            this._renameWindow = new AskRenamePopup.AskRenamePopup(this, fileItem, allowReturnOnSameName, () => {
                this._renameWindow = null;
                this.newFolderDoRename = null;
                this._renamingFile = null;
            });
        }
    }

    fileExistsOnDesktop(searchName) {
        const listOfFileNamesOnDesktop = this.updateFileList().map(f => f.fileName);
        if (listOfFileNamesOnDesktop.includes(searchName)) {
            return true;
        } else {
            return false;
        }
    }

    getDesktopUniqueFileName(fileName) {
        let fileParts = DesktopIconsUtil.getFileExtensionOffset(fileName);
        let i = 0;
        let newName = fileName;

        while (this.fileExistsOnDesktop(newName)) {
            i += 1;
            newName = `${fileParts.basename} ${i}${fileParts.extension}`;
        }
        return newName;
    }

    doNewFolder(position = null, suggestedName = null, opts = {rename: true}) {
        this.unselectAll();

        if (!position) {
            position = [this._clickX, this._clickY];
        }

        const baseName = suggestedName ? suggestedName :  _('New Folder');
        let newName = this.getDesktopUniqueFileName(baseName);

        if (newName) {
            let dir = DesktopIconsUtil.getDesktopDir().get_child(newName);
            try {
                dir.make_directory(null);
                const info = new Gio.FileInfo();
                info.set_attribute_string('metadata::nautilus-drop-position', `${position.join(',')}`);
                info.set_attribute_string('metadata::nautilus-icon-position', '');
                dir.set_attributes_from_info(info, Gio.FileQueryInfoFlags.NONE, null);
            } catch (e) {
                console.error(e, 'Failed to create folder');
                const header = _('Folder Creation Failed');
                const text = _('Error while trying to create a Folder');
                this.dbusManager.doNotify(header, text);
                if (position || suggestedName) {
                    return null;
                }
                return null;
            }
            if (opts.rename) {
                this.newFolderDoRename = newName;
            }
            if (position || suggestedName) {
                return dir.get_uri();
            }
        }
        return null;
    }

    _newDocument(template) {
        const file = Gio.File.new_for_path(template);
        if ((file == null) || !file.query_exists(null)) {
            return;
        }

        const fullName = file.get_basename();
        const finalName = this.getDesktopUniqueFileName(fullName);

        let destination = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP), finalName]));

        try {
            file.copy(destination, Gio.FileCopyFlags.NONE, null, null);
            const info = new Gio.FileInfo();
            info.set_attribute_string('metadata::nautilus-drop-position', `${this._clickX},${this._clickY}`);
            info.set_attribute_string('metadata::nautilus-icon-position', '');
            destination.set_attributes_from_info(info, Gio.FileQueryInfoFlags.NONE, null);
        } catch (e) {
            console.error(e, `Failed to create template ${e.message}`);
            const header = _('Template Creation Failed');
            const text = _('Error while trying to create a Document');
            this.dbusManager.doNotify(header, text);
        }
    }

    _addSortingMenu() {
        this._menu.add(new Gtk.SeparatorMenuItem());

        this._cleanUpMenuItem = new Gtk.MenuItem({label: _('Arrange Icons')});
        this._cleanUpMenuItem.connect('activate', () => this._sortAllFilesFromGridsByPosition());
        this._menu.add(this._cleanUpMenuItem);

        this._ArrangeByMenuItem = new Gtk.MenuItem({label: _('Arrange By...')});
        this._menu.add(this._ArrangeByMenuItem);
        this._addSortingSubMenu();
    }

    _addSortingSubMenu() {
        this._arrangeSubMenu = DesktopIconsUtil.createDesktopMenu();
        this._ArrangeByMenuItem.set_submenu(this._arrangeSubMenu);

        this._keepArrangedMenuItem = new Gtk.CheckMenuItem({label: _('Keep Arranged...')});
        Prefs.desktopSettings.bind('keep-arranged', this._keepArrangedMenuItem, 'active', 3);
        this._arrangeSubMenu.add(this._keepArrangedMenuItem);

        this._keepStackedMenuItem = new Gtk.CheckMenuItem({label: _('Keep Stacked by type...')});
        Prefs.desktopSettings.bind('keep-stacked', this._keepStackedMenuItem, 'active', 3);
        this._arrangeSubMenu.add(this._keepStackedMenuItem);
        this._keepArrangedMenuItem.bind_property('active', this._cleanUpMenuItem, 'sensitive', 6);

        this._sortSpecialFilesMenuItem = new Gtk.CheckMenuItem({label: _('Sort Home/Drives/Trash...')});
        Prefs.desktopSettings.bind('sort-special-folders', this._sortSpecialFilesMenuItem, 'active', 3);
        this._arrangeSubMenu.add(this._sortSpecialFilesMenuItem);

        this._arrangeSubMenu.add(new Gtk.SeparatorMenuItem());

        this._radioName = new Gtk.RadioMenuItem({label: _('Sort by Name')});
        this._arrangeSubMenu.add(this._radioName);
        this._radioDescName = new Gtk.RadioMenuItem({label: _('Sort by Name Descending')});
        this._radioDescName.join_group(this._radioName);
        this._arrangeSubMenu.add(this._radioDescName);
        this._radioTimeName = new Gtk.RadioMenuItem({label: _('Sort by Modified Time')});
        this._radioTimeName.join_group(this._radioName);
        this._arrangeSubMenu.add(this._radioTimeName);
        this._radioKindName = new Gtk.RadioMenuItem({label: _('Sort by Type')});
        this._radioKindName.join_group(this._radioName);
        this._arrangeSubMenu.add(this._radioKindName);
        this._radioSizeName = new Gtk.RadioMenuItem({label: _('Sort by Size')});
        this._radioSizeName.join_group(this._radioName);
        this._arrangeSubMenu.add(this._radioSizeName);
        this.doArrangeRadioButtons();
        this._radioName.connect('activate', () => {
            this.setIfActive(this._radioName, Enums.SortOrder.NAME);
        });
        this._radioDescName.connect('activate', () => {
            this.setIfActive(this._radioDescName, Enums.SortOrder.DESCENDINGNAME);
        });
        this._radioTimeName.connect('activate', () => {
            this.setIfActive(this._radioTimeName, Enums.SortOrder.MODIFIEDTIME);
        });
        this._radioKindName.connect('activate', () => {
            this.setIfActive(this._radioKindName, Enums.SortOrder.KIND);
        });
        this._radioSizeName.connect('activate', () => {
            this.setIfActive(this._radioSizeName, Enums.SortOrder.SIZE);
        });

        this._arrangeSubMenu.show_all();
    }

    onToggleStackUnstackThisTypeClicked(type, typeInList, unstackList) {
        if (!unstackList) {
            unstackList = Prefs.getUnstackList();
            typeInList = unstackList.includes(type);
        }
        if (typeInList) {
            let index = unstackList.indexOf(type);
            unstackList.splice(index, 1);
        } else {
            unstackList.push(type);
        }
        Prefs.setUnstackList(unstackList);
    }

    doStacks(restack) {
        const selected = this._getCurrentKeyboardIcon()?.uri;
        if (restack) {
            for (let fileItem of this._fileList) {
                fileItem.removeFromGrid(false);
            }
        }
        if (!this.stackInitialCoordinates && !this._allFileList) {
            this._allFileList = [];
            this._saveStackInitialCoordinates();
            this._keepArrangedMenuItem.hide();
            this._cleanUpMenuItem.hide();
            restack = false;
        }
        this._sortAllFilesFromGridsByKindStacked(restack);
        this._reassignFilesToDesktop();
        if (selected) {
            this._fileList.forEach(icon => icon.isKeyboardSelected = (icon.uri === selected));
        }
    }

    _unstack() {
        if (this.stackInitialCoordinates && this._allFileList) {
            this._fileList.forEach(f => f.removeFromGrid(false));
            this._restoreStackInitialCoordinates();
            this._fileList = this._allFileList;
            this._allFileList = null;
            this._keepArrangedMenuItem.show();
            this._cleanUpMenuItem.show();
            if (this.keepArranged) {
                this.doSorts();
            } else {
                this._addFilesToDesktop(this._fileList, Enums.StoredCoordinates.PRESERVE);
            }
        }
    }

    _saveStackInitialCoordinates() {
        this.stackInitialCoordinates = [];
        for (let fileItem of this._fileList) {
            this.stackInitialCoordinates.push([fileItem.fileName, fileItem.savedCoordinates]);
        }
    }

    _restoreStackInitialCoordinates() {
        if (this.stackInitialCoordinates && this.stackInitialCoordinates.length != 0) {
            this._allFileList.forEach(fileItem => {
                this.stackInitialCoordinates.forEach(savedItem => {
                    if (savedItem[0] == fileItem.fileName) {
                        fileItem.savedCoordinates = savedItem[1];
                    }
                });
            });
        }
        this.stackInitialCoordinates = null;
    }

    _makeStackTopMarkerFolder(type, list) {
        let stackAttribute = type.split('/')[1];
        let fileItem = new stackItem.stackItem(
            this,
            stackAttribute,
            type,
            Enums.FileType.STACK_TOP
        );
        list.push(fileItem);
    }

    _sortAllFilesFromGridsByKindStacked(restack) {
        /**
         *
         */
        function determineStackTopSizeOrTime() {
            for (let item of otherFiles) {
                if (item.isStackMarker) {
                    for (let unstackitem of stackedFiles) {
                        if (item.attributeContentType == unstackitem.attributeContentType) {
                            item.size = unstackitem.fileSize;
                            item.time = unstackitem.modifiedTime;
                            break;
                        }
                    }
                }
            }
        }

        let specialFiles = [];
        let directoryFiles = [];
        let validDesktopFiles = [];
        let otherFiles = [];
        let stackedFiles = [];
        let newFileList = [];
        let stackTopMarkerFolderList = [];
        let unstackList = Prefs.getUnstackList();
        if (this._allFileList && restack) {
            this._fileList = this._allFileList;
        }
        this._sortByName(this._fileList);
        for (let fileItem of this._fileList) {
            if (fileItem.isSpecial) {
                specialFiles.push(fileItem);
                continue;
            }
            if (fileItem.isDirectory) {
                directoryFiles.push(fileItem);
                continue;
            }
            if (fileItem._isValidDesktopFile) {
                validDesktopFiles.push(fileItem);
                continue;
            } else {
                let type = fileItem.attributeContentType;
                let stacked = false;
                for (let item of otherFiles) {
                    if (type == item.attributeContentType) {
                        stackedFiles.push(fileItem);
                        stacked = true;
                    }
                }
                if (!stacked) {
                    fileItem.isStackTop = true;
                    otherFiles.push(fileItem);
                }
                continue;
            }
        }
        for (let a of otherFiles) {
            let instack = false;
            for (let c of stackedFiles) {
                if (c.attributeContentType == a.attributeContentType) {
                    instack = true;
                    break;
                }
            }
            if (!instack) {
                a.stackUnique = true;
            }
            continue;
        }
        for (let item of otherFiles) {
            if (!item.stackUnique) {
                this._makeStackTopMarkerFolder(item.attributeContentType, stackTopMarkerFolderList);
                item.isStackTop = false;
                stackedFiles.push(item);
            }
            if (item.stackUnique) {
                stackTopMarkerFolderList.push(item);
            }
            item.updateIcon().catch(e => {
                print(`Exception while updating an icon: ${e.message}\n${e.stack}`);
            });
        }
        otherFiles = [];
        this._sortByName(specialFiles);
        this._sortByName(directoryFiles);
        this._sortByName(validDesktopFiles);
        this._sortByKindByName(stackedFiles);
        this._sortByKindByName(stackTopMarkerFolderList);
        otherFiles.push(...specialFiles);
        otherFiles.push(...validDesktopFiles);
        otherFiles.push(...directoryFiles);
        otherFiles.push(...stackTopMarkerFolderList);
        /**
         *
         * @param a
         * @param b
         */
        function bySize(a, b) {
            return  a.fileSize - b.fileSize;
        }
        /**
         *
         * @param a
         * @param b
         */
        function byTime(a, b) {
            return  a._modifiedTime - b._modifiedTime;
        }
        switch (Prefs.getSortOrder()) {
        case Enums.SortOrder.NAME:
            this._sortByName(otherFiles);
            break;
        case Enums.SortOrder.DESCENDINGNAME:
            this._sortByName(otherFiles);
            otherFiles.reverse();
            this._sortByName(stackedFiles);
            stackedFiles.reverse();
            break;
        case Enums.SortOrder.MODIFIEDTIME:

            stackedFiles.sort(byTime);
            determineStackTopSizeOrTime();
            otherFiles.sort(byTime);
            break;
        case Enums.SortOrder.KIND:
            break;
        case Enums.SortOrder.SIZE:
            stackedFiles.sort(bySize);
            determineStackTopSizeOrTime();
            otherFiles.sort(bySize);
            break;
        default:
            break;
        }
        for (let item of otherFiles) {
            newFileList.push(item);
            let itemtype = item.attributeContentType;
            for (let unstackitem of stackedFiles) {
                if (unstackList.includes(unstackitem.attributeContentType) && (unstackitem.attributeContentType == itemtype)) {
                    newFileList.push(unstackitem);
                }
            }
        }
        if (this._allFileList) {
            this._allFileList = this._fileList;
        }
        this._fileList = newFileList;
    }

    setIfActive(buttonname, choice) {
        if (buttonname.get_active()) {
            Prefs.setSortOrder(choice);
        }
    }

    _sortByName(fileList) {
        /**
         *
         * @param a
         * @param b
         */
        function byName(a, b) {
            // sort by label name instead of the the fileName or displayName so that the "Home" folder is sorted in the correct order
            // alphabetical sort taking into account accent characters & locale, natural language sort for numbers, ie 10.etc before 2.etc
            // other options for locale are best fit, or by specifying directly in function below for translators
            return a._label.get_text().localeCompare(b._label.get_text(), {sensitivity: 'accent', numeric: 'true', localeMatcher: 'lookup'});
        }
        fileList.sort(byName);
    }

    _sortByKindByName(fileList) {
        /**
         *
         * @param a
         * @param b
         */
        function byKindByName(a, b) {
            return a.attributeContentType.localeCompare(b.attributeContentType) ||
             a._label.get_text().localeCompare(b._label.get_text(), {sensitivity: 'accent', numeric: 'true', localeMatcher: 'lookup'});
        }
        fileList.sort(byKindByName);
    }

    _sortAllFilesFromGridsByName(order) {
        this._sortByName(this._fileList);
        if (order == Enums.SortOrder.DESCENDINGNAME) {
            this._fileList.reverse();
        }
        this._reassignFilesToDesktop();
    }

    _sortAllFilesFromGridsByPosition() {
        if (this.keepArranged) {
            return;
        }
        this._fileList.map(f => f.removeFromGrid(false));
        let cornerInversion = Prefs.get_start_corner();
        if (!cornerInversion[0] && !cornerInversion[1]) {
            this._fileList.sort((a, b) =>   {
                if (a._x1 < b._x1) {
                    return -1;
                }
                if (a._x1 > b._x1) {
                    return 1;
                }
                if (a._y1 < b._y1) {
                    return -1;
                }
                if (a._y1 > b._y1) {
                    return 1;
                }
                return 0;
            });
        }
        if (cornerInversion[0] && cornerInversion[1]) {
            this._fileList.sort((a, b) =>   {
                if (a._x1 < b._x1) {
                    return 1;
                }
                if (a._x1 > b._x1) {
                    return -1;
                }
                if (a._y1 < b._y1) {
                    return 1;
                }
                if (a._y1 > b._y1) {
                    return -1;
                }
                return 0;
            });
        }
        if (cornerInversion[0] && !cornerInversion[1]) {
            this._fileList.sort((a, b) =>   {
                if (a._x1 < b._x1) {
                    return 1;
                }
                if (a._x1 > b._x1) {
                    return -1;
                }
                if (a._y1 < b._y1) {
                    return -1;
                }
                if (a._y1 > b._y1) {
                    return 1;
                }
                return 0;
            });
        }
        if (!cornerInversion[0] && cornerInversion[1]) {
            this._fileList.sort((a, b) =>   {
                if (a._x1 < b._x1) {
                    return -1;
                }
                if (a._x1 > b._x1) {
                    return 1;
                }
                if (a._y1 < b._y1) {
                    return 1;
                }
                if (a._y1 > b._y1) {
                    return -1;
                }
                return 0;
            });
        }
        this._reassignFilesToDesktop();
    }

    _sortAllFilesFromGridsByModifiedTime() {
        /**
         *
         * @param a
         * @param b
         */
        function byTime(a, b) {
            return  a._modifiedTime - b._modifiedTime;
        }
        this._fileList.sort(byTime);
        this._reassignFilesToDesktop();
    }

    _sortAllFilesFromGridsBySize() {
        /**
         *
         * @param a
         * @param b
         */
        function bySize(a, b) {
            return  a.fileSize - b.fileSize;
        }
        this._fileList.sort(bySize);
        this._reassignFilesToDesktop();
    }

    _sortAllFilesFromGridsByKind() {
        let specialFiles = [];
        let directoryFiles = [];
        let validDesktopFiles = [];
        let otherFiles = [];
        let newFileList = [];
        for (let fileItem of this._fileList) {
            if (fileItem._isSpecial) {
                specialFiles.push(fileItem);
                continue;
            }
            if (fileItem._isDirectory) {
                directoryFiles.push(fileItem);
                continue;
            }
            if (fileItem._isValidDesktopFile) {
                validDesktopFiles.push(fileItem);
                continue;
            } else {
                otherFiles.push(fileItem);
                continue;
            }
        }
        this._sortByName(specialFiles);
        this._sortByName(directoryFiles);
        this._sortByName(validDesktopFiles);
        this._sortByKindByName(otherFiles);
        newFileList.push(...specialFiles);
        newFileList.push(...validDesktopFiles);
        newFileList.push(...directoryFiles);
        newFileList.push(...otherFiles);
        if (this._fileList.length == newFileList.length) {
            this._fileList = newFileList;
        }
        this._reassignFilesToDesktop();
    }

    _reassignFilesToDesktop() {
        if (!this.sortSpecialFolders) {
            this._reassignFilesToDesktopPreserveSpecialFiles();
            return;
        }
        for (let fileItem of this._fileList) {
            fileItem.savedCoordinates = null;
            fileItem.dropCoordinates = null;
        }
        this._addFilesToDesktop(this._fileList, Enums.StoredCoordinates.ASSIGN);
    }

    _reassignFilesToDesktopPreserveSpecialFiles() {
        let specialFiles = [];
        let otherFiles = [];
        let newFileList = [];
        for (let fileItem of this._fileList) {
            if (fileItem._isSpecial) {
                specialFiles.push(fileItem);
                continue;
            }
            if (!fileItem._isSpecial) {
                otherFiles.push(fileItem);
                fileItem.savedCoordinates = null;
                fileItem.dropCoordinates = null;
                continue;
            }
        }
        newFileList.push(...specialFiles);
        newFileList.push(...otherFiles);
        if (this._fileList.length == newFileList.length) {
            this._fileList = newFileList;
        }
        this._addFilesToDesktop(this._fileList, Enums.StoredCoordinates.PRESERVE);
    }

    doArrangeRadioButtons() {
        switch (Prefs.getSortOrder()) {
        case Enums.SortOrder.NAME:
            this._radioName.set_active(true);
            break;
        case Enums.SortOrder.DESCENDINGNAME:
            this._radioDescName.set_active(true);
            break;
        case Enums.SortOrder.MODIFIEDTIME:
            this._radioTimeName.set_active(true);
            break;
        case Enums.SortOrder.KIND:
            this._radioKindName.set_active(true);
            break;
        case Enums.SortOrder.SIZE:
            this._radioSizeName.set_active(true);
            break;
        default:
            this._radioName.set_active(true);
            Prefs.setSortOrder(Enums.SortOrder.NAME);
            break;
        }
    }

    doSorts(cleargrids) {
        if (cleargrids) {
            this._fileList.map(f => f.removeFromGrid(false));
        }
        switch (Prefs.getSortOrder()) {
        case Enums.SortOrder.NAME:
            this._sortAllFilesFromGridsByName();
            break;
        case Enums.SortOrder.DESCENDINGNAME:
            this._sortAllFilesFromGridsByName(Enums.SortOrder.DESCENDINGNAME);
            break;
        case Enums.SortOrder.MODIFIEDTIME:
            this._sortAllFilesFromGridsByModifiedTime();
            break;
        case Enums.SortOrder.KIND:
            this._sortAllFilesFromGridsByKind();
            break;
        case Enums.SortOrder.SIZE:
            this._sortAllFilesFromGridsBySize();
            break;
        default:
            this._addFilesToDesktop(this._fileList, Enums.StoredCoordinates.PRESERVE);
            break;
        }
    }
};
