import { AudioLines, Bluetooth, Cable, Disc3, Radio, Usb, Wifi } from "lucide-react";

/** An input's icon, by the streamer's word for what it is (stream.radio, digital.usb): Device ›
 *  Sources, the command palette and a second screen's Sources tab. */
export function sourceIcon(klass: string): typeof AudioLines {
  if (/bluetooth/i.test(klass)) return Bluetooth;
  if (/radio/i.test(klass)) return Radio;
  if (/usb/i.test(klass)) return Usb;
  if (/media|stream/i.test(klass)) return Wifi;
  if (/cd|disc/i.test(klass)) return Disc3;
  if (/digital|analog|spdif|toslink/i.test(klass)) return Cable;
  return AudioLines;
}
