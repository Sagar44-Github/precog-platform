// Line icons for every kind of host and network device: the 2D counterparts of the 3D models (world/hostMeshes.js).
// Drawn on a 24 x 24 grid with currentColor, so they work inside the 2D map (as <g>) and in panels (as <svg>).
const ICONS = {
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 10c0 1.7 3.6 3 8 3s8-1.3 8-3M4 14c0 1.7 3.6 3 8 3s8-1.3 8-3',
  workstation: 'M3 4h18v12H3zM9 20h6M12 16v4M6.5 12.5v-2M10 12.5V9M13.5 12.5V8M17 12.5v-3',
  laptop: 'M5 5h14v10H5zM2 19h20l-2.5-4h-15zM10 17.5h4',
  printer: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7zM17 11h.01',
  web_server: 'M3 4h10v16H3zM5.5 8h5M5.5 11.5h5M5.5 15h2M12 15a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0M12 15h9M16.5 10.5c-2.4 2.6-2.4 6.4 0 9c2.4-2.6 2.4-6.4 0-9',
  mail_server: 'M3 6h18v12H3zM3 7l9 7 9-7',
  app_server: 'M3 4h18v16H3zM3 8.5h18M6 6.3h.01M8.5 6.3h.01M9.5 11.5L7 14l2.5 2.5M14.5 11.5L17 14l-2.5 2.5',
  vpn_gateway: 'M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11M12 15v2.5',
  file_server: 'M3 6h6.5l2 2.5H21V20H3zM3 11.5h18',
  storage: 'M3 4h18v5H3zM3 9.5h18v5H3zM3 15h18v5H3zM17.5 6.5h.01M17.5 12h.01M17.5 17.5h.01M6 6.5h6M6 12h6M6 17.5h6',
  pki_server: 'M15.5 8.5m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 12l-8 8M6 18l2 2M8.5 15.5l2 2M15.5 8.5h.01',
  domain_controller: 'M4 3h16v18H4zM12 9.5m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M7.5 17a4.5 4.5 0 0 1 9 0',
  rack_server: 'M5 2.5h14v19H5zM5 7.2h14M5 12h14M5 16.8h14M8 5h.01M8 9.6h.01M8 14.4h.01M8 19.2h.01M11 5h5M11 9.6h5M11 14.4h5M11 19.2h5',
  iot_camera: 'M3 7l13-3 1.6 6.5-13 3zM17 6.5l3.5-.8.8 3.3-3.5.8M9.5 12.5L11 18M6 21h10M11 18v3',
  iot_sensor: 'M12 13m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 15v6M8 9.5a5.5 5.5 0 0 1 8 0M5.2 6.5a9.6 9.6 0 0 1 13.6 0M8.5 21h7',
  mqtt_broker: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 9V4M12 15v5M9.4 10.5L5 8M14.6 10.5L19 8M9.4 13.5L5 16M14.6 13.5L19 16M12 3h.01M4.2 7.5h.01M19.8 7.5h.01M4.2 16.5h.01M19.8 16.5h.01M12 21h.01',
  plc: 'M3 5h18v14H3zM8 5v14M13 5v14M5.5 8.5h.01M5.5 12h.01M5.5 15.5h.01M15.5 8.5h3M15.5 12h3M15.5 15.5h3M10.5 8v8',
  router: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 10V5.5M10 7.3l2-2 2 2M12 14v4.5M10 16.7l2 2 2-2M5.5 12H10M8.2 10l2 2-2 2M18.5 12H14M15.8 10l-2 2 2 2',
  switch: 'M2 7h20v10H2zM6 10.5h8M12 9l2 1.5-2 1.5M18 13.5h-8M12 12l-2 1.5 2 1.5',
  firewall: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19',
  internet: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c-5 5-5 13 0 18c5-5 5-13 0-18M4.5 7.5h15M4.5 16.5h15',
}

/** Path data of a host or device type; an unknown type is drawn as a server. */
export const iconPath = (type) => ICONS[type] || ICONS.rack_server

export function HostIcon({ type, size = 18, title }) {
  return (
    <svg className="host-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" role={title ? 'img' : undefined} aria-hidden={title ? undefined : 'true'}>
      {title ? <title>{title}</title> : null}
      <path d={iconPath(type)} />
    </svg>
  )
}
