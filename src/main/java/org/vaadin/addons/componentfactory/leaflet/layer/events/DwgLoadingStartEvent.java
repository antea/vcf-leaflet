package org.vaadin.addons.componentfactory.leaflet.layer.events;

import com.vaadin.flow.component.DomEvent;
import com.vaadin.flow.component.EventData;
import org.vaadin.addons.componentfactory.leaflet.LeafletMap;
import org.vaadin.addons.componentfactory.leaflet.layer.dwg.DwgLayer;
import org.vaadin.addons.componentfactory.leaflet.layer.events.types.DwgEventType;

/**
 * Fired when a {@link DwgLayer} starts loading something (engine, drawing file, background change...).
 */
@DomEvent("leaflet-dwg_loading_start")
public class DwgLoadingStartEvent extends LeafletEvent {

    public DwgLoadingStartEvent(LeafletMap source, boolean fromClient,
            @EventData("event.detail.target.options.uuid") String layerId) {
        super(source, fromClient, layerId, DwgEventType.dwg_loading_start);
    }
}
