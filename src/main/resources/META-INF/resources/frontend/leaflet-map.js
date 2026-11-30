/*-
 * #%L
 * Leaflet
 * %%
 * Copyright (C) 2023 Vaadin Ltd
 * %%
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 * #L%
 */

/*
 * This file incorporates work licensed under the Apache License, Version 2.0
 * Copyright 2020 Gabor Kokeny and contributors
 */

import {html, PolymerElement} from "@polymer/polymer/polymer-element.js";
import {ThemableMixin} from "@vaadin/vaadin-themable-mixin/vaadin-themable-mixin.js";
import './leaflet-base.js';
import './leaflet-more.js'

import {LeafletTypeConverter} from "./leaflet-type-converter.js";
import {DomUtil} from "leaflet/dist/leaflet-src.esm";
// https://github.com/geoman-io/leaflet-geoman/issues/1339
export default globalThis.L;

class LeafletMap extends ThemableMixin(PolymerElement) {
  static get template() {
    return html`
      <div
        id="map"
        style="position: relative; width: 100%; height: 100%;"
      ></div>
    `;
  }

  static get is() {
    return "leaflet-map";
  }

  /**
   * Called when the element is added to a document.
   * Can be called multiple times during the lifetime of an element.
   * Uses include adding document-level event listeners.
   * (For listeners local to the element, you can use annotated event listeners.)
   */
  connectedCallback() {
    super.connectedCallback();
    // console.log("LeafletMap - connectedCallback()");
    this._installResizeObserver();
  }

  /**
   * Called when the element is removed from a document.
   * Can be called multiple times during the lifetime of an element.
   * Uses include removing event listeners added in connectedCallback.
   */
  disconnectedCallback() {
    super.disconnectedCallback();
    // console.log("LeafletMap - disconnectedCallback()");
    this._uninstallResizeObserver();
  }

  /**
   * Initializes and installs a ResizeObserver instance to monitor size changes of the current map.
   * When size changes are detected, it debounces the updates to prevent frequent render updates the layout.
   */
  _installResizeObserver() {
    if (this._resizeObserver || typeof ResizeObserver === "undefined") {
      return;
    }
    const DEBOUNCE_TIMEOUT = 500; //Control resize event burst, delay certain time in X ms.
    const invalidateMapSize = () => this.map?.invalidateSize({ pan: false });
    this._resizeObserver = new ResizeObserver((entries) => {
      const { width, height } = entries[entries.length - 1].contentRect;
      if (!width || !height) {
        return; // hidden (tab, dialog, collapsed panel): nothing to lay out, fires again when shown
      }
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(invalidateMapSize, DEBOUNCE_TIMEOUT);
    });
    this._resizeObserver.observe(this);
  }

  _uninstallResizeObserver() {
    clearTimeout(this._resizeTimer);
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
  }

  /**
   * 	Called after property values are set and local DOM is initialized.
   *  Use for one-time configuration of your component after local DOM is initialized.
   * (For configuration based on property values, it may be preferable to use an observer.)
   */
  ready() {
    super.ready();
    console.info("LeafletMap - ready() leaflet map is ready.");
    // console.log("LeafletMap - ready() mapOptions: {}", this.mapOptions);

    this.leafletConverter = new LeafletTypeConverter(L);
    // console.log("LeafletMap - ready() using converter", this.leafletConverter);
    // init leaflet map
    let options = JSON.parse(this.mapOptions)
    options = this.leafletConverter.tryToSetCrs(options)
    options.pmIgnore = false;
    // 1. Set Opt-In immediately
    L.PM.setOptIn(true);
    this.map = this.toLeafletMap(options);
    const geomanEvents = [
      "pm:globaleditmodetoggled",
      "pm:globaldragmodetoggled",
      "pm:globalremovalmodetoggled",
      "pm:globaldrawmodetoggled"
    ];

    geomanEvents.forEach(eventName => {
      this.map.on(eventName, (e) => {
        console.info("Geoman Button Toggle Fired Successfully!", eventName, e.enabled);
        this.dispatchEvent(new CustomEvent(eventName, {
          detail: {
            enabled: e.enabled
          },
          bubbles: true,   // Let it float up to parent components
          composed: true  // Let it break through Shadow DOM walls
        }));
      });
    });
  }

  /**
   * Called each time after the component is updated from the server side.
   */
  afterServerUpdate() {
    // console.log("LeafletMap - afterServerUpdate() !!!!!!");
    console.log(
      "LeafletMap - afterServerUpdate() mapOptions: {}",
      this.mapOptions
    );
    if (!this.mapInitialized) {
      this.map.whenReady(() => {
        console.log("LeafletMap - whenReady()");
        this.map.invalidateSize();
        this.$server.onMapReadyEventHandler();
      });
    } else {
      console.log(
        "LeafletMap - afterServerUpdate() Leaflet Map already initialized"
      );
    }
  }

  /**
   * this will call a specific function operation.functionName found here
   */
  callGeneralLeafletFunction(operation) {
    let target = this._findTargetLayer(operation);

    let leafletArgs = JSON.parse(operation.arguments);
    leafletArgs = leafletArgs.map((arg) =>
        this.leafletConverter.convert(arg, this)
    );
    let leafletGeneralFn = this[operation.functionName];
    if (leafletGeneralFn) {
      return leafletGeneralFn.apply(this, [target, leafletArgs]);
    }
  }

  /**
   * We need this method to keep in sync the uuid assigned by the server to all new layers
   */
  setUuid(layer, args) {
    layer.options["uuid"] = args[0] ;
  }

  /**
   * updates layer options to make it editable (pmIgnore false) or not editable (pmIgnore true) and reinits the given
   * layer.
   */
  setPmIgnore(layer, pmIgnore) {
    layer.options.pmIgnore = pmIgnore;
    L.PM.reInitLayer(layer);
  }

  /**
   * Sets the given {@code simpleCustomCrs} to the {@code map.options.crs}.
   */
  setCustomCrs(simpleCustomCrs) {
    this.map.options.crs = this.leafletConverter.addSimpleCustomCrs(simpleCustomCrs);
  }

  /**
   * this will call a specific function operation.functionName invoking it on the layer  operation.layerId
   */
  callLeafletFunction(operation) {
    // console.info("LeafletMap - callLeafletFunction()", operation);

    let target = this._findTargetLayer(operation);

    let leafletArgs = JSON.parse(operation.arguments);
    leafletArgs = leafletArgs.map((arg) =>
      this.leafletConverter.convert(arg, this)
    );
    // console.log("LeafletMap - callLeafletFunction() - leafletArgs", leafletArgs);
    if ((operation.functionName === "addLayer")) {
      this.tryToAddGeomanListeners(leafletArgs[0]);
    }
    if (operation.functionName === "setCustomCrs") {
      this.setCustomCrs(leafletArgs[0]);
    }
    let leafletFn = target[operation.functionName];
    // console.log("LeafletMap - callLeafletFunction() - leafletFn", leafletFn);

    if (leafletFn) {
      let result = leafletFn.apply(target, leafletArgs);
      // console.log("LeafletMap - callLeafletFunction() - result", result);
      return result;
    } else if (operation.functionName.startsWith("pm")) {
      this._callPMFunction(target, operation.functionName, leafletArgs);
    }
  }

  /**
   * sets PmIgnore to the given value for all layers in the given container recursively and to the container itself.
   */
  setPmIgnoreRecursively(container, pmIgnore) {
    this.setPmIgnore(container, pmIgnore)
    if (container instanceof L.LayerGroup) {
      container.eachLayer((layer) => { // Using arrow function preserves 'this'
          this.setPmIgnoreRecursively(layer, pmIgnore);
      });
    }
  }

  _callPMFunction(target, functionName, leafletArgs) {
    if ("pm.setMarkerDrawIcon" === functionName) {
      this._pmSetMarkerDrawIcon(target.pm, leafletArgs[0]);
      return;
    }
    // we are adding Editing functions to our map
    if ("pm.addControls" === functionName) {
      L.PM.reInitLayer(this.map);

      if (!this._pmCreateRegistered) { //ensure we add the listener only once
        let thisLeafletMap = this;
        // every new Layer that is created by the user should have a pm:update listener to sync with the server
        this.map.on("pm:create", function (event) {
          if (thisLeafletMap._isInteresting(event.layer)) {
            event.layer.on("pm:update", thisLeafletMap.onLayerEditedOnClient, this);
          }
        }, this);
        this._pmCreateRegistered = true;
      }
      if (!this._layerAddRegistered) { //ensure we add the listener only once
        this.map.on('layeradd', function (e) {
          const addedLayer = e.layer;
          if (addedLayer._pmTempLayer === true) {
            return; // these are Geoman helper markers/draggers, we ignore them
          }
          //Safely access Geoman's tracked global editable layer group container
          const editableGroup = this.map.pm && this.map.pm.globalOptions && this.map.pm.globalOptions.layerGroup;
          if (!editableGroup) {
            return; //editing is not on. we can return
          }

          //Helper function to recursively check if our editable layer group container
          // holds this added layer inside any of its nested children/sub-groups
          function isDescendantOf(parentContainer, layerToFind) {
            let found = false;
            if (typeof parentContainer.hasLayer === 'function' && parentContainer.hasLayer(layerToFind)) {
              return true;
            }
            if (typeof parentContainer.eachLayer === 'function') {
              parentContainer.eachLayer(function (subGroup) {
                if (!found && subGroup instanceof L.LayerGroup) {
                  if (isDescendantOf(subGroup, layerToFind)) {
                    found = true;
                  }
                }
              });
            }
            return found;
          }
          //If the layer being added belongs somewhere inside the editable layer group sub tree, pmIgnore false. otherwise pmIgnore true
          let descendantOfEditableLayerGroup = isDescendantOf(editableGroup, addedLayer);
          this.setPmIgnore(addedLayer, !descendantOfEditableLayerGroup);
        }, this);
        this._layerAddRegistered = true;
      }
    }
    if ("pm.enableEditing" === functionName) {
      this.setPmIgnoreRecursively(target.pm.globalOptions.layerGroup, false);
      return;
    }

    let pm = target.pm;
    let simpleFunctionName = functionName.replace("pm.", "");

    let pmFn = pm[simpleFunctionName]
    if (pmFn) {
      if (leafletArgs.length > 0) {
        pmFn.call(pm, leafletArgs[0]);
      } else pmFn.call(pm);
    }
  }

  _pmSetMarkerDrawIcon(pm, drawIcon) {
    let drawOptions = pm.Draw.getOptions()
    drawOptions.markerStyle.icon = drawIcon
    pm.Draw.setOptions(drawOptions);
  }

  _findTargetLayer(operation) {
    let target;
    if (this.map.options.uuid === operation.layerId) {
      target = this.map;
    } else {
      if (operation.controlOperation) {
        target = this.getControl(operation.layerId);
      } else {
        target = this.getLayer(operation.layerId);
      }
    }

    if (target == null) {
      target = this._findChildLayer(this.map, operation.layerId);
    }

    return target;
  }

  _findChildLayer(head, layerId) {
    if (head.options.uuid === layerId) {
      return head;
    }
    if (head.eachLayer) {
      let found;
      head.eachLayer((child) => {
        if (!found) {
          found = this._findChildLayer(child, layerId);
        } else {
          return found;
        }
      });
      if (found) {
        return found;
      }
    }
  }

  hasLayer(layerId) {
    return this.map._layers && this.getLayer(layerId);
  }

  getLayer(layerId) {
    return this.map._layers[layerId];
  }

  getControl(controlId) {
    return this.map._controls[controlId];
  }

  toLeafletMap(options) {
    // console.log("LeafletMap - initialize map with options: {}", options);
    let mapElement = this.shadowRoot.getElementById("map");
    // console.log("LeafletMap - using DOM element: {}", mapElement);
    console.log("With Options" + options)
    let leafletMap = L.map(mapElement, options);
    leafletMap._controls = [];
    this.events
      .slice()
      .forEach((event) =>
        this.registerEventListener(leafletMap, event.leafletEvent)
      );
    // console.log("LeafletMap - map has been created with options", options);
    return leafletMap;
  }

  registerMapEventListener(layer, events) {
    this.registerEventListener(layer, events[0]);
  }

  registerEventListener(layer, event) {
    let found = this.getEventMap().find((e) => e.events.indexOf(event) >= 0);
    let eventListener = this.onBaseEventHandler;
    if (found) {
      if (!found.condition || found.condition.call(this, layer)) {
        eventListener = found.handler;
      }
    }
    console.info(
      "LeafletMap - registerEventListener() register listener for event",
      { event: event }
    );

    layer.on(event, eventListener, this);
   }

  getEventMap() {
    if (!this.eventMap) {
      this.eventMap = [
        {
          events: [
            "click",
            "dblclick",
            "mousedown",
            "mouseup",
            "mouseover",
            "mouseout",
            "mousemove",
            "contextmenu",
            "preclick",
          ],
          handler: this.onMouseEventEventHandler,
        },
        {
          events: ["keypress", "keydown", "keyup"],
          handler: this.onKeyboardEventHandler,
        },
        {
          events: ["resize"],
          handler: this.onResizeEventHandler,
        },
        {
          events: ["zoomanim"],
          handler: this.onZoomAnimEventHandler,
        },
        {
          events: ["dragend"],
          handler: this.onDragEndEventHandler,
        },
        {
          events: ["layeradd", "layerremove"],
          handler: this.onLayerEventHandler,
        },
        {
          events: ["baselayerchange", "overlayadd", "overlayremove"],
          handler: this.onLayersControlEventHandler,
        },
        {
          events: ["move"],
          condition: (layer) => layer.options.leafletType === "Marker",
          handler: this.onMoveEventHandler,
        },
        {
          events: ["popupclose", "popupopen"],
          handler: this.onPopupEventHandler,
        },
        {
          events: ["tooltipclose", "tooltipopen"],
          handler: this.onTooltipEventHandler,
        },
        {
          events: ["locationfound"],
          handler: this.onLocationEventHandler,
        },
        {
          events: ["locationerror"],
          handler: this.onErrorEventHandler,
        },
        {
          events: ["tileerror", "tileload", "tileloadstart", "tileunload"],
          handler: this.onTileEventHandler,
        },
        {
          events: ["pm:create", "pm:remove", "pm:change", "pm:dragend", "pm:update"],
          handler: this.onGeomanEventHandler,
        },
      ];
    }
    return this.eventMap;
  }

  onMouseEventEventHandler(event) {
    console.info("LeafletMap - onMouseEventEventHandler()", event);
    this.dispatchEvent( new CustomEvent("leaflet-"+ event.type, { detail: event }));
  }
  onKeyboardEventHandler(event) {
    console.info("LeafletMap - onKeyboardEventHandler()", event);
    this.dispatchEvent( new CustomEvent("leaflet-"+ event.type, { detail: event }));
  }
  onResizeEventHandler(event) {
    console.info("LeafletMap - onResizeEventHandler()", event);
    this.dispatchEvent( new CustomEvent("resize", { detail: event }));
  }
  onZoomAnimEventHandler(event) {
    console.info("LeafletMap - onZoomAnimEventHandler()", event);
    this.dispatchEvent( new CustomEvent("zoomanim", { detail: event }));
  }
  onDragEndEventHandler(event) {
    console.info("LeafletMap - onDragEndEventHandler()", event);
    this.dispatchEvent( new CustomEvent("dragend", { detail: event }));
  }
  onLayerEventHandler(event) {
    console.info("LeafletMap - onLayerEventHandler()", event);
    this.dispatchEvent( new CustomEvent(event.type, { detail: event }));
  }
  onMoveEventHandler(event) {
    console.info("LeafletMap - onMoveEventHandler()", event);
    this.dispatchEvent( new CustomEvent("leaflet-move", { detail: event }));
  }
  onPopupEventHandler(event) {
    console.info("LeafletMap - onPopupEventHandler()", event);
    this.dispatchEvent( new CustomEvent(event.type, { detail: event }));
  }
  onTooltipEventHandler(event) {
    console.info("LeafletMap - onTooltipEventHandler()", event);
    this.dispatchEvent( new CustomEvent(event.type, { detail: event }));
  }
  onLocationEventHandler(event) {
    console.info("LeafletMap - onLocationEventHandler()", event);
    this.dispatchEvent( new CustomEvent("locationfound", { detail: event }));
  }
  onErrorEventHandler(event) {
    console.info("LeafletMap - onErrorEventHandler()", event);
    this.dispatchEvent( new CustomEvent("locationerror", { detail: event } ));
  }
  onLayersControlEventHandler(event) {
    console.info("LeafletMap - onLayersControlEventHandler()", event);
    this.dispatchEvent( new CustomEvent(event.type, { detail: event }));
  }
  onBaseEventHandler(event) {
    console.info("LeafletMap - onBaseEventHandler()", event);
    this.dispatchEvent( new CustomEvent("leaflet-"+ event.type, { detail: event }));
  }
  onTileEventHandler(event) {
    console.info("LeafletMap - onTileEventHandler()", event);
    this.dispatchEvent( new CustomEvent(event.type, { detail: event }));
  }

  onGeomanEventHandler(event) {
    console.info("LeafletMap - onGeomanEventHandler()", event);
    event["parentLayer"] = this.map.pm.globalOptions?.layerGroup?.options.uuid;
    this.dispatchEvent(new CustomEvent(event.type, {detail: event}));
  }

  // this is a client-only listener that inform the server that some layer needs to be synchronized
  onLayerEditedOnClient(event) {
    this.$server.layerEdited(event.layer.options.uuid, event.shape, event.layer._latlng, event.layer._latlngs,
        event.layer._radius, event.layer.options.text)
  }

  _isInteresting(layer) {
    return layer instanceof L.Marker
        || layer instanceof L.CircleMarker
        || layer instanceof L.Polyline
        || layer instanceof L.Rectangle
        || layer instanceof L.Polygon
        || layer instanceof L.Circle
  }

  tryToAddGeomanListeners(layer) {
    if (!this.map.pm)
      return;
    let thisLeafletMap = this

    if (layer instanceof L.LayerGroup) {
      layer.eachLayer(function (child) {
        thisLeafletMap.tryToAddGeomanListeners(child)
      })
    }

    if (this._isInteresting(layer)) {
      // if a layer is created here, we need to listen for modification and inform the server
      // layer.on("pm:dragend", this.onLayerDraggedOnClient, this);
      layer.on("pm:update", this.onLayerEditedOnClient, this);
    }
  }

  /**
   * Fit to the bounds that include all the layers inside
   */
  fitToInnerLayerBounds() {
    let bounds = L.latLngBounds();

    this.map.eachLayer(function (layer) {
      if (layer.getBounds) {
        bounds.extend(layer.getBounds());
      }
    });

    this.map.fitBounds(bounds); // Optionally fit the map to the combined bounds
  }

  /**
   * Let us make TileLayers grayscale
   * @param add boolean, true will make the TileLayers grayscale
   */
  addOrRemoveGrayscaleInLeafletLayer = function (add) {
    this.map.eachLayer(function (layer) {
      if (layer instanceof L.TileLayer) {
        const tileContainer = layer._container;
        if (add)
          DomUtil.addClass(tileContainer, 'grayscale')
        else
          DomUtil.removeClass(tileContainer, 'grayscale')
      }
    });
  }

}

customElements.define(LeafletMap.is, LeafletMap);


