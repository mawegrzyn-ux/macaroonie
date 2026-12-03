// Remote support on the tablet (remote/agent.js): the page opened from the
// device menu (five taps in the top left corner), the question shown when
// someone in Store tech wants to connect, and the bar saying who is
// connected, with Stop. All drawn over the app, which keeps running.
import { useEffect, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { hasNative } from './native'

const NAVY = '#1f2a44'
const PINK = '#f4a7b9'
const RED = '#630812'

export function useAgentState(agent) {
  const [state, setState] = useState(agent.state)
  useEffect(() => agent.subscribe(setState), [agent])
  return state
}

function Button({ label, onPress, ghost, danger, testID }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} focusable
      style={({ pressed }) => [ghost ? s.ghost : danger ? s.danger : s.button, pressed && s.pressed]}>
      <Text style={ghost ? s.ghostText : s.buttonText}>{label}</Text>
    </Pressable>
  )
}

function Line({ label, value, good }) {
  return (
    <View style={s.line}>
      <Text style={s.lineLabel}>{label}</Text>
      <Text style={[s.lineValue, good === true && s.good, good === false && s.bad]}>{value}</Text>
    </View>
  )
}

/** The Remote support page. */
export function RemoteScreen({ agent, onBack }) {
  const st = useAgentState(agent)
  const [unlinking, setUnlinking] = useState(false)
  return (
    <ScrollView style={s.page} contentContainerStyle={s.pageWrap}>
      <Text style={s.brand}>Macaroonie</Text>
      <Text style={s.heading}>Remote support</Text>
      <Text style={s.lead}>
        Lets someone in Store tech see this tablet's screen and, once control is switched on, use it, to help from a distance.
        Every session is recorded, and this tablet shows who is connected, with a Stop button.
      </Text>
      {!hasNative && <Text style={s.warn}>This copy of the app has no remote support yet: install the latest app.</Text>}

      {!st.link && !st.linking && (
        <Button label="Link this tablet" onPress={() => agent.link()} testID="remote-link" />
      )}
      {!st.link && st.linking && (
        <View style={s.card}>
          <Text style={s.lead}>In Store tech, open Remote access, then Link a device, and type:</Text>
          <Text style={s.code} testID="remote-code">{st.code?.code || '...'}</Text>
          <Text style={s.small}>The code works for 15 minutes; a new one comes after that.</Text>
          {st.error && <Text style={s.warn}>{st.error}</Text>}
          <Button label="Cancel" ghost onPress={() => agent.cancelLink()} />
        </View>
      )}

      {st.link && (
        <View style={s.card}>
          <Line label="Linked as" value={`${st.link.name} at ${st.link.venue_name || ''}${st.link.tenant_name ? ' (' + st.link.tenant_name + ')' : ''}`} />
          <Line label="Connection" value={st.conn === 'online' ? 'Online' : st.conn === 'connecting' ? 'Connecting...' : 'Offline'} good={st.conn === 'online'} />
          <Line label="Before someone connects" value={st.consent === 'ask' ? 'This tablet asks first' : 'They connect without asking'} />
          <Line label="Control" value={st.control ? 'On: Store tech can use the screen' : 'Off: Store tech can only watch'} good={st.control} />
          {!st.control && (
            <>
              <Text style={s.small}>
                Switch it on in Android's settings: Accessibility, then Macaroonie remote support (sometimes under Installed apps or Downloaded apps).
              </Text>
              <Button label="Open accessibility settings" ghost onPress={() => agent.openSettings()} testID="remote-control-settings" />
            </>
          )}
          <Line label="Screen sharing" value={st.sharing ? 'On' : 'Off: Android asks each time'} good={st.sharing} />
          {!st.keepSharing ? (
            <>
              <Text style={s.small}>
                Android asks someone at the tablet to tap Start now each time the screen is shared. Keep it on and Store tech can connect without anyone here, until the tablet restarts.
              </Text>
              <Button label="Keep screen sharing on" ghost onPress={() => agent.keepSharing(true)} testID="remote-keep" />
            </>
          ) : (
            <Button label="Stop keeping it on" ghost onPress={() => agent.keepSharing(false)} />
          )}
          {!unlinking
            ? <Button label="Unlink this tablet" ghost onPress={() => setUnlinking(true)} />
            : (
              <View style={s.row}>
                <Button label="Yes, unlink it" danger onPress={() => { setUnlinking(false); agent.unlink() }} />
                <Button label="Keep it linked" ghost onPress={() => setUnlinking(false)} />
              </View>
            )}
        </View>
      )}
      <Button label="Back" onPress={onBack} testID="remote-back" />
    </ScrollView>
  )
}

/** Someone wants to connect: Allow or Don't allow, closing by itself. */
export function AskPrompt({ agent }) {
  const st = useAgentState(agent)
  const [now, setNow] = useState(Date.now())
  const ask = st.asking
  useEffect(() => {
    if (!ask) return undefined
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [ask])
  if (!ask) return null
  const left = Math.max(0, Math.ceil((ask.until - now) / 1000))
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => agent.decline()}>
      <View style={s.shade}>
        <View style={s.ask}>
          <Text style={s.askTitle}>Allow remote support?</Text>
          <Text style={s.askText}>
            {ask.by}{ask.group ? ` (${ask.group})` : ''} wants to {ask.view_only ? 'see' : 'see and control'} this screen.
          </Text>
          <Text style={s.askSmall}>Closes by itself in {left} s. Android may then ask you to tap Start now.</Text>
          <View style={s.row}>
            <Pressable onPress={() => agent.allow()} accessibilityRole="button" testID="remote-allow" style={({ pressed }) => [s.allow, pressed && s.pressed]}>
              <Text style={s.allowText}>Allow</Text>
            </Pressable>
            <Pressable onPress={() => agent.decline()} accessibilityRole="button" testID="remote-decline" hasTVPreferredFocus style={({ pressed }) => [s.deny, pressed && s.pressed]}>
              <Text style={s.denyText}>Don't allow</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

/** Who is connected, at the top of the screen, with Stop. */
export function ConnectedBar({ agent }) {
  const st = useAgentState(agent)
  if (!st.session) return null
  return (
    <View style={s.barWrap} pointerEvents="box-none">
      <View style={s.bar}>
        <Text style={s.barText} numberOfLines={1}>
          {st.session.by} {st.session.view_only ? 'can see this screen' : 'is connected'}
          {!st.sharing ? ' (screen sharing is off)' : ''}
        </Text>
        <Pressable onPress={() => agent.stopSession()} accessibilityRole="button" testID="remote-stop" style={({ pressed }) => [s.stop, pressed && s.pressed]}>
          <Text style={s.stopText}>Stop</Text>
        </Pressable>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: NAVY },
  pageWrap: { flexGrow: 1, justifyContent: 'center', padding: 32, gap: 16, maxWidth: 760, alignSelf: 'center', width: '100%' },
  brand: { color: PINK, fontSize: 18, fontWeight: '800', letterSpacing: 1 },
  heading: { color: '#ffffff', fontSize: 30, fontWeight: '800' },
  lead: { color: '#d7dcea', fontSize: 17, lineHeight: 24 },
  small: { color: '#9aa3bb', fontSize: 14, lineHeight: 20 },
  warn: { color: '#ffd38a', fontSize: 15, lineHeight: 21 },
  card: { backgroundColor: '#2b3858', borderRadius: 18, padding: 22, gap: 12 },
  code: { color: '#ffffff', fontSize: 48, fontWeight: '800', letterSpacing: 6, textAlign: 'center', marginVertical: 8 },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  lineLabel: { color: '#9aa3bb', fontSize: 15 },
  lineValue: { color: '#ffffff', fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  good: { color: '#8fe3a6' },
  bad: { color: '#ffd38a' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  button: { minHeight: 52, paddingHorizontal: 24, borderRadius: 14, backgroundColor: PINK, justifyContent: 'center', alignItems: 'center' },
  buttonText: { color: NAVY, fontSize: 17, fontWeight: '800' },
  ghost: { minHeight: 52, paddingHorizontal: 20, borderRadius: 14, borderWidth: 2, borderColor: PINK, justifyContent: 'center', alignItems: 'center' },
  ghostText: { color: PINK, fontSize: 16, fontWeight: '700' },
  danger: { minHeight: 52, paddingHorizontal: 20, borderRadius: 14, backgroundColor: '#c0392b', justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.75 },
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  ask: { backgroundColor: '#ffffff', borderRadius: 20, padding: 28, gap: 14, width: '100%', maxWidth: 560 },
  askTitle: { color: RED, fontSize: 26, fontWeight: '800' },
  askText: { color: '#1a1a1a', fontSize: 18, lineHeight: 25 },
  askSmall: { color: '#555b6e', fontSize: 14 },
  allow: { flexGrow: 1, minHeight: 56, borderRadius: 14, backgroundColor: RED, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  allowText: { color: '#ffffff', fontSize: 18, fontWeight: '800' },
  deny: { flexGrow: 1, minHeight: 56, borderRadius: 14, borderWidth: 2, borderColor: '#9aa3bb', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  denyText: { color: '#1a1a1a', fontSize: 18, fontWeight: '700' },
  barWrap: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: RED, borderRadius: 14, paddingLeft: 18, paddingRight: 6, paddingVertical: 6, maxWidth: '92%', elevation: 8 },
  barText: { color: '#ffffff', fontSize: 15, fontWeight: '700', flexShrink: 1 },
  stop: { minHeight: 48, minWidth: 72, borderRadius: 10, backgroundColor: '#ffffff', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14 },
  stopText: { color: RED, fontSize: 16, fontWeight: '800' },
})
