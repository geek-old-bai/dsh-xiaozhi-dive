// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type * as React from 'react'
import type { ClientLocale } from '#client-ui'
import type { createPreferences } from '../preferences.ts'
import type { CreatePortal } from '../call-surface.ts'
import { callRobot, callStateLabel } from '../call-robot.ts'
import { translation } from '../localization.ts'
import { preferencePrefix } from '../settings-storage.ts'
import { desktopLabels } from './labels.ts'
import { watchAnchor } from './anchor.ts'
import { connectRobot } from './bridge.ts'
import { captionRows, scrollCaption } from './captions.ts'
import type { DesktopPhone } from './phone.ts'
import type { Pet } from './protocol.ts'
import styles from './robot.css'

type Options = {
  phone: DesktopPhone
  prefs: ReturnType<typeof createPreferences>
  core: XiaozhiDiveUI['xiaozhiClient']
  locale: ClientLocale
  showDevice: () => void
  portal: CreatePortal
  robotStyles: string
}

export function desktopControls(react: typeof React, options: Options) {
  const { phone, prefs, core, locale, portal, showDevice, robotStyles } = options
  const { createElement: h, useSyncExternalStore, useState, useLayoutEffect, useRef } = react
  const guideKey = preferencePrefix + 'call-guide.v1'
  const fallback = translation(core)
  const t = (s: string) => (Object.hasOwn(desktopLabels, s) ? locale.text(s, desktopLabels) : fallback(s))
  let guide: (() => void) | undefined
  let explained = false
  const guided: DesktopPhone = {
    ...phone,
    async primary() {
      if (!phone.get().view) {
        try {
          explained ||= localStorage.getItem(guideKey) === 'seen'
        } catch {}
        if (!explained) {
          guide?.()
          return
        }
      }
      await phone.primary()
    },
  }
  const hangup = () => phone.hangup()
  const button = (
    title: string,
    onClick: () => void,
    props: Record<string, unknown> = {},
    content: React.ReactNode = title,
  ) => h('button', { type: 'button', title, 'aria-label': title, onClick, ...props }, content)
  function useStateOfCall() {
    useSyncExternalStore(locale.subscribe, locale.current)
    const current = useSyncExternalStore(phone.subscribe, phone.get)
    const { floating } = useSyncExternalStore(prefs.subscribe, prefs.get)
    return { ...current, floating }
  }

  function Account({ wide = true }: { wide?: boolean }) {
    const { view, floating } = useStateOfCall()
    const [error, fail] = useState(false)
    const marker = useRef<HTMLSpanElement>(null)
    const [row, setRow] = useState<HTMLElement | null>(null)
    useLayoutEffect(() => {
      // The footer slot sits above Settings. Mount beside the launcher,
      // never inside its menu button. Keep the slot as a narrow/legacy fallback.
      const slot = marker.current?.closest('[data-slot="sidebar.footer.action"]')
      const footer = slot?.parentElement?.parentElement
      if (!wide || !footer) {
        setRow(null)
        return
      }
      const sync = () => {
        const launcher = footer.querySelector(
          '[data-slot="sidebar.settings"] [data-slot="settings.launcher"]',
        )
        setRow(launcher?.parentElement ?? null)
      }
      const observer = new MutationObserver(sync)
      observer.observe(footer, { childList: true, subtree: true })
      sync()
      return () => observer.disconnect()
    }, [wide])
    const name = t(floating ? '隐藏桌面机器人' : '显示桌面机器人')
    const title = floating && view ? name + ' · ' + t('隐藏后通话仍会继续。可在账号旁挂断。') : name
    const controls = h(
      'div',
      { 'data-xz-footer': wide ? 'wide' : 'rail' },
      h('style', null, styles),
      view &&
        !floating &&
        button(
          t('挂断'),
          hangup,
          { 'data-xz-end': '', 'data-xz-footer-end': '' },
          h(
            'svg',
            { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'currentColor', 'aria-hidden': true },
            h('path', {
              d: 'M2 11Q12 3 22 11Q23 12 22 13L20 16Q19 17 18 16L15 14V11Q12 10 9 11V14L6 16Q5 17 4 16L2 13Q1 12 2 11Z',
            }),
          ),
        ),
      button(
        title,
        () => fail(!prefs.set('floating', !floating)),
        {
          role: 'switch',
          'aria-checked': floating,
          'aria-label': t('显示桌面机器人'),
          'data-xz-visibility': '',
        },
        h(
          'svg',
          {
            viewBox: '0 0 20 20',
            width: 20,
            height: 20,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.55,
            strokeLinecap: 'round',
            'aria-hidden': true,
          },
          h('path', {
            d: 'M10 3v3M9 3h2M5 6h10q2 0 2 2v6q0 2-2 2H5q-2 0-2-2V8q0-2 2-2ZM7 10v2m6-2v2M1 10v2m18-2v2',
          }),
        ),
      ),
      error && h('small', { role: 'alert' }, t('无法保存设置')),
    )
    return h(
      react.Fragment,
      null,
      h('span', { ref: marker, hidden: true }),
      wide && row ? portal(controls, row) : controls,
    )
  }

  function Guide({ dismiss }: { dismiss: () => void }) {
    const ref = useRef<HTMLDialogElement>(null)
    useLayoutEffect(() => {
      const el = ref.current!
      el.showModal()
      return () => el.close()
    }, [])
    const start = () => {
      dismiss()
      if (!phone.get().sessionId) {
        void phone.primary()
        return
      }
      explained = true
      try {
        localStorage.setItem(guideKey, 'seen')
      } catch {}
      void phone.primary()
    }
    const item = (label: string, note: string) =>
      h('div', null, h('strong', null, t(label)), h('p', null, t(note)))
    return h(
      'dialog',
      { ref, 'data-xz-guide': '', 'aria-label': t('首次使用小智通话'), onCancel: dismiss },
      h('header', null, callRobot(h, 'awake', false), t('首次使用小智通话')),
      item('1. 设备', '未激活时，先在小智设备中完成绑定。'),
      item('2. 麦克风', '接通后语音会发送给配置的小智服务。切换应用或最小化仍会收音，锁屏或挂断时停止。'),
      item('3. 电脑操作', '新指令跟随当前对话。需要操作应用时，DSH 会按需请求授权。'),
      h(
        'footer',
        null,
        button(t('小智设备'), () => {
          dismiss()
          showDevice()
        }),
        button(t('暂不开启'), dismiss),
        button(t('继续接通'), start, { 'data-xz-allow': '' }),
      ),
    )
  }

  function Caption({ text, expanded }: { text: string; expanded: boolean }) {
    const ref = useRef<HTMLSpanElement>(null)
    useLayoutEffect(() => {
      if (!expanded && ref.current) return scrollCaption(ref.current)
    }, [expanded])
    return h('span', { 'data-xz-clip': '' }, h('span', { ref, dir: 'auto' }, text))
  }
  function Overlay() {
    const { sessionId, view, notice, activation, floating } = useStateOfCall()
    const [permission, ask] = useState(false)
    const [native, setNative] = useState(false)
    const [details, expand] = useState(false)
    const hasChoice = !!view?.preview
    const [anchor, place] = useState({ anchorX: 0.5, anchorY: 0.07, dark: false })
    const bridge = useRef<ReturnType<typeof connectRobot>>(undefined)
    useLayoutEffect(() => {
      guide = () => ask(true)
      return () => {
        guide = undefined
      }
    }, [])
    useLayoutEffect(() => {
      // A manual handoff is always available in details. It must not
      // interrupt live captions by expanding on every ordinary chat turn.
      expand(hasChoice)
    }, [sessionId, hasChoice, !!view])
    useLayoutEffect(() => (floating ? watchAnchor(sessionId, place) : undefined), [sessionId, floating])
    useLayoutEffect(() => {
      setNative(false)
      if (!floating) {
        ask(false)
        expand(false)
        return
      }
      const connection = connectRobot(setNative, (command) => {
        if (command === 'hide') prefs.set('floating', false)
        else if (command === 'hangup') hangup()
        else void guided.primary()
      })
      bridge.current = connection
      return () => {
        bridge.current = undefined
        connection?.stop()
      }
    }, [floating])
    const interrupt =
      view &&
      (view.phase === 'speaking' || view.phase === 'waiting' || view.excerpt?.reading || view.stopFeedback)
    const pose = view?.robot
    const state: Pet['state'] = !view
      ? notice
        ? 'error'
        : 'off'
      : view.state === '已暂停收音'
        ? 'muted'
        : view.state === '语音重连中' || pose === 'joining'
          ? 'connecting'
          : pose === 'asleep' || pose === 'sensing'
            ? 'armed'
            : pose === 'thinking'
              ? 'thinking'
              : pose === 'speaking'
                ? 'speaking'
                : 'listening'
    const label = permission ? t('请在 DSH 确认') : callStateLabel(view?.state ?? '未连接', t)
    const action = t(view?.wakeNow ? '点按唤醒' : interrupt ? '打断' : view ? '小智机器人' : '小智通话')
    const enabled = !permission && (!view || !!view.wakeNow || !!interrupt)
    const end = t('挂断')
    useLayoutEffect(() => {
      if (floating)
        bridge.current?.paint({ ...anchor, active: !!view, enabled, label, action, hangup: end, state })
    }, [floating, anchor, !!view, enabled, label, action, end, state])
    const more = !!view && details
    const rows = captionRows(view)
    const showPanel = !!(
      notice ||
      more ||
      hasChoice ||
      view?.offer ||
      view?.cancelTask ||
      view?.task ||
      view?.excerpt ||
      rows.length ||
      view?.hint
    )
    const toggle = t(more ? '关闭详情' : '查看通话')
    const tools =
      view &&
      h(
        'div',
        { 'data-xz-tools': '' },
        view.offer && button(t('发给 DSH'), () => void view.offer?.send()),
        view.cancelTask && button(t('停任务'), view.cancelTask),
        view.excerpt?.play && button(t(view.excerpt.reading ? '停止朗读' : '本机朗读'), view.excerpt.play),
        ...(view.preview?.items?.map((item, i) => button(item.name, item.select, { key: i })) ?? []),
      )
    return portal(
      h(
        react.Fragment,
        null,
        h('style', null, robotStyles + styles),
        permission && h(Guide, { dismiss: () => ask(false) }),
        floating &&
          (!native || !!showPanel) &&
          h(
            'div',
            {
              'data-xz-desktop-pet': state,
              'data-native': native,
              style: {
                left: 'clamp(min(180px, 50vw), ' + anchor.anchorX * 100 + '%, max(50vw, 100vw - 180px))',
                top: anchor.anchorY * 100 + '%',
              },
            },
            !native &&
              h(
                'div',
                { 'data-xz-pill': '' },
                button(
                  action,
                  () => void guided.primary(),
                  { 'data-xz-primary': '', disabled: !enabled },
                  h(
                    react.Fragment,
                    null,
                    callRobot(h, pose ?? 'asleep', false),
                    h('span', null, h('b', null, action), h('small', { role: 'status' }, label)),
                  ),
                ),
                view && button(end, hangup, { 'data-xz-hangup': '', 'data-xz-end': '' }),
                button(t('隐藏桌面机器人'), () => prefs.set('floating', false), { 'data-xz-hide': '' }, '×'),
              ),
            showPanel &&
              !permission &&
              h(
                'section',
                { 'data-xz-info': '' },
                notice &&
                  h('div', { role: 'status' }, t(notice), activation && button(t('小智设备'), showDevice)),
                view &&
                  button(
                    toggle,
                    () => expand(!more),
                    {
                      'aria-expanded': more,
                      'data-xz-detail': '',
                      'data-captions': rows.length > 0,
                      'aria-label': [toggle, ...rows.map((row) => t(row.speaker) + ' ' + row.text)].join(
                        '。',
                      ),
                    },
                    h(
                      react.Fragment,
                      null,
                      rows.length
                        ? h(
                            'span',
                            { 'data-xz-lines': '' },
                            ...rows.map(({ speaker, text }) =>
                              h(
                                'span',
                                { key: speaker, 'data-xz-row': speaker },
                                h('span', { 'data-xz-speaker': '' }, t(speaker)),
                                h(Caption, { text, expanded: more }),
                              ),
                            ),
                          )
                        : h('span', { 'data-xz-note': '' }, t(view.task || view.hint || toggle)),
                      h(
                        'svg',
                        { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
                        h('path', {
                          d: 'M4 6l4 4 4-4',
                          stroke: 'currentColor',
                          strokeWidth: 1.6,
                          strokeLinecap: 'round',
                          strokeLinejoin: 'round',
                        }),
                      ),
                    ),
                  ),
                view &&
                  more &&
                  h(
                    'div',
                    null,
                    rows.length > 0 && view.task && h('p', null, t(view.task)),
                    view.tool && h('small', null, view.tool),
                    view.excerpt &&
                      !rows.some((row) => row.speaker === 'DSH') &&
                      h('p', null, view.excerpt.text),
                    tools,
                  ),
              ),
          ),
      ),
      document.body,
    )
  }
  return { Account, Overlay, guided }
}
