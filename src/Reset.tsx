import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import './Reset.css'
import { useTranslator } from './i18n'
import type { Mode } from './mode'

interface ResetProps {
    onReset: () => void;
    /** The length being played, and the way over to the other one. */
    mode?: Mode;
    onSwitch?: (mode: Mode) => void;
}

/**
 * Starting over, behind a confirmation.
 *
 * It throws away a game that can take half an hour, so one stray click must
 * not be enough — and the confirmation says what goes and what stays rather
 * than asking "are you sure?".
 */
function Reset({ onReset, mode = 'full', onSwitch }: ResetProps) {
    const { t } = useTranslator();
    const [asking, setAsking] = useState(false);

    useEffect(() => {
        if (!asking) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setAsking(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [asking]);

    return (
        <>
            <button
                type="button"
                className="control control--icon"
                onClick={() => setAsking(true)}
                aria-label={t('reset.open')}
                title={t('reset.open')}
            >
                ↺
            </button>

            {/* On the body: the corner it is opened from sits under the answer
                box, and would keep the question under it as well. */}
            {asking && createPortal(
                <div className="reset" role="dialog" aria-modal="true" aria-label={t('reset.open')}>
                    <div className="reset__card">
                        <h2 className="reset__title">{t('reset.title')}</h2>
                        <p className="reset__text">{t('reset.what')}</p>
                        <div className="reset__actions">
                            <button
                                type="button"
                                className="reset__button"
                                onClick={() => setAsking(false)}
                            >
                                {t('reset.cancel')}
                            </button>
                            <button
                                type="button"
                                className="reset__button reset__button--danger"
                                onClick={() => {
                                    setAsking(false);
                                    onReset();
                                }}
                            >
                                {t('reset.confirm')}
                            </button>
                        </div>
                        {/* Nothing is lost this way: each length has its own save. */}
                        {onSwitch && (
                            <p className="reset__other">
                                {t(mode === 'short' ? 'mode.aboutFull' : 'mode.aboutShort')}
                                <button
                                    type="button"
                                    className="reset__button"
                                    onClick={() => {
                                        setAsking(false);
                                        onSwitch(mode === 'short' ? 'full' : 'short');
                                    }}
                                >
                                    {t(mode === 'short' ? 'mode.toFull' : 'mode.toShort')}
                                </button>
                            </p>
                        )}
                    </div>
                </div>,
                document.body,
            )}
        </>
    );
}

export default Reset;
