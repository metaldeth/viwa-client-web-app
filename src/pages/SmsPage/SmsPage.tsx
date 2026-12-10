import { FC, useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import styles from './SmsPage.module.scss';
import CabinetAuthShell from '../../components/CabinetAuthShell';
import CodeInputGroup from '../../components/CodeInputGroup/CodeInputGroup';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { getFormatPhone } from '../../helpers/getFormattedPhone';
import { useOnline } from '../../hooks/useOnline';
import { useTimer } from '../../hooks/useTimer';
import { useAppDispatch, useAppSelector } from '../../app/hooks/store';
import { selectSendCodeToPhone } from '../../state/auth/selectors';
import { Loader } from '@asnefedov/uikit/Loader';
import { CheckCodeResponse } from '../../types/serverInterface/clientDTO';
import { AnimatePresence, motion } from 'framer-motion';
import { checkCodeAndCreateClientThunk, sendCodeToPhoneThunk } from '../../state/auth/thunk';
import { POST_AUTH_HOME_PATH } from '../../state/auth/navigation';
import { clientDiag } from '../../utils/clientDiag';
import {
  AUTH_OFFLINE_MESSAGE,
  buildSmsAuthPath,
  CodeEntryPhase,
  getCodeEntryTitle,
  getFlashcallFallbackHint,
  getResendReadyLabel,
  getResendWaitingLabel,
  getSendCodeErrorMessage,
  isAuthTransportError,
  OtpChannel,
  parseOtpChannel,
  parseSendCodeApiError,
} from '../../utils/authSendCode';

const smsCodeLength = 4;

const SmsPage: FC = () => {
  const dispatch = useAppDispatch();

  const { machineSerial, time, phone, channel: channelParam } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const sendCodeState = useAppSelector(selectSendCodeToPhone());
  const optimisticSend = Boolean(
    (location.state as { optimisticSend?: boolean } | null)?.optimisticSend,
  );

  const [channel, setChannel] = useState<OtpChannel>(() => parseOtpChannel(channelParam));
  const [canRequest, setCanRequest] = useState(false);
  const [isLoadRequest, setIsLoadRequest] = useState(false);
  const [isValidCode, setIsValidCode] = useState(true);
  const [resetVersion, setResetVersion] = useState(0);
  const [resendError, setResendError] = useState('');
  const [isResending, setIsResending] = useState(false);
  const [checkTransportError, setCheckTransportError] = useState('');
  const online = useOnline();

  const codeInputGroupInvalidRef = useRef<() => void>();

  const { currentTime, start, stop } = useTimer();

  const formattedPhone = String(phone);
  const isOnRequest = true;
  const isValidRequest = true;

  const channelEyebrow = channel === 'SMS' ? 'SMS' : 'ЗВОНОК';

  useEffect(() => {
    setChannel(parseOtpChannel(channelParam));
  }, [channelParam]);

  const handleCompleteTimer = useCallback(() => {
    setCanRequest(true);
  }, []);

  const handleStartTimer = useCallback(() => {
    start(Number(time), handleCompleteTimer);
  }, [start, time, handleCompleteTimer]);

  useEffect(() => {
    if (!optimisticSend || sendCodeState.isLoading) {
      return;
    }

    if (sendCodeState.isReject) {
      const message = getSendCodeErrorMessage(sendCodeState.lastError);
      const parsed = parseSendCodeApiError(sendCodeState.lastError);
      setResendError(message);
      clientDiag('auth', 'send_code_rejected', { phone, error: message }, 'error');

      if (parsed.retryAfterSeconds != null && parsed.retryAfterSeconds > 0) {
        start(parsed.retryAfterSeconds, handleCompleteTimer);
        setCanRequest(false);
      } else {
        stop();
        setCanRequest(true);
      }
      return;
    }

    const result = sendCodeState.lastResult;
    if (!result || !phone) {
      return;
    }

    setResendError('');
    setChannel(result.channel);
    clientDiag('auth', 'send_code_fulfilled', {
      phone,
      channel: result.channel,
      cooldownSeconds: result.cooldownSeconds,
    });
    start(result.cooldownSeconds, handleCompleteTimer);

    const nextPath = buildSmsAuthPath(result.cooldownSeconds, phone, result.channel, machineSerial);
    if (location.pathname !== nextPath) {
      navigate(nextPath, { replace: true, state: location.state });
    }
  }, [
    handleCompleteTimer,
    location.pathname,
    location.state,
    machineSerial,
    navigate,
    optimisticSend,
    phone,
    sendCodeState.isLoading,
    stop,
    sendCodeState.isReject,
    sendCodeState.lastError,
    sendCodeState.lastResult,
    start,
  ]);

  useEffect(() => {
    if (!canRequest) {
      handleStartTimer();
    }
  }, [canRequest, handleStartTimer]);

  const handleInvalidRequest = () => {
    codeInputGroupInvalidRef.current?.();
  };

  const handleChangeCode = (codeLength: number) => {
    if (codeLength <= smsCodeLength) {
      setIsValidCode(true);
    }
  };

  const handleCompleteCode = (code: string) => {
    if (!online) {
      setCheckTransportError(AUTH_OFFLINE_MESSAGE);
      return;
    }

    setCheckTransportError('');
    setIsLoadRequest(true);
    clientDiag('auth', 'check_code_submit', {
      phone: formattedPhone,
      machineSerial: machineSerial ?? null,
      codeLength: code.length,
    });

    if (isOnRequest) {
      dispatch(
        checkCodeAndCreateClientThunk({
          phoneNumber: formattedPhone,
          code,
          machineSerial,
        }),
      )
        .unwrap()
        .then((response: CheckCodeResponse) => {
          if (response?.accessToken) {
            setIsValidCode(true);
            clientDiag('auth', 'check_code_ok', {
              phone: formattedPhone,
              clientId: response.client?.id,
            });
            navigate(POST_AUTH_HOME_PATH, { replace: true });
          } else {
            setIsValidCode(false);
            clientDiag('auth', 'check_code_no_token', { phone: formattedPhone }, 'warn');
          }

          setIsLoadRequest(false);
        })
        .catch((error: unknown) => {
          const transport = isAuthTransportError(error);
          setIsValidCode(!transport);
          setCheckTransportError(transport ? getSendCodeErrorMessage(error) : '');
          setIsLoadRequest(false);
          clientDiag(
            'auth',
            'check_code_rejected',
            {
              phone: formattedPhone,
              error: transport ? getSendCodeErrorMessage(error) : String(error),
            },
            'error',
          );
        });
    } else {
      setTimeout(() => {
        if (isValidRequest) {
          setIsValidCode(true);
          navigate(POST_AUTH_HOME_PATH, { replace: true });
        } else {
          setIsValidCode(false);
          handleInvalidRequest();
        }

        setIsLoadRequest(false);
      }, 3000);
    }
  };

  const handleTryRequestCode = () => {
    if (!online) {
      setResendError(AUTH_OFFLINE_MESSAGE);
      return;
    }

    setIsValidCode(true);
    setResendError('');
    setCheckTransportError('');
    setIsResending(true);

    if (isOnRequest) {
      clientDiag('auth', 'resend_code_submit', { phone: formattedPhone });
      dispatch(sendCodeToPhoneThunk(formattedPhone))
        .unwrap()
        .then((response) => {
          setResetVersion((version) => version + 1);
          setChannel(response.channel);
          setCanRequest(false);
          start(response.cooldownSeconds, handleCompleteTimer);
          navigate(
            buildSmsAuthPath(
              response.cooldownSeconds,
              formattedPhone,
              response.channel,
              machineSerial,
            ),
            { replace: true },
          );
        })
        .catch((error: unknown) => {
          const parsed = parseSendCodeApiError(error);
          setResendError(getSendCodeErrorMessage(error));

          if (parsed.retryAfterSeconds != null && parsed.retryAfterSeconds > 0) {
            start(parsed.retryAfterSeconds, handleCompleteTimer);
            setCanRequest(false);
            return;
          }

          setCanRequest(true);
        })
        .finally(() => {
          setIsResending(false);
        });
    }
  };

  const sendPhase: CodeEntryPhase =
    isResending || (optimisticSend && sendCodeState.isLoading)
      ? 'pending'
      : resendError
        ? 'failed'
        : 'ready';

  const renderDescription = () => {
    const formatted = phone ? getFormatPhone(phone, true) : '';

    if (sendPhase === 'pending') {
      return <>Отправляем запрос на сервер. Звонок и SMS ещё не заказаны.</>;
    }

    if (sendPhase === 'failed') {
      return <>Сервер не подтвердил отправку. Повторите запрос.</>;
    }

    if (channel === 'SMS') {
      return (
        <>
          Мы отправили SMS на номер <span className={styles.phoneHighlight}>{formatted}</span>
        </>
      );
    }

    return (
      <>
        Ответить не нужно — введите последние 4 цифры номера входящего звонка на{' '}
        <span className={styles.phoneHighlight}>{formatted}</span>
      </>
    );
  };

  const resendLabel =
    sendPhase === 'pending'
      ? 'Отправляем запрос…'
      : canRequest
        ? getResendReadyLabel(channel)
        : getResendWaitingLabel(currentTime, channel);

  return (
    <CabinetAuthShell
      eyebrow={channelEyebrow}
      title={getCodeEntryTitle(channel, sendPhase)}
      description={renderDescription()}
      mainLayout="scroll"
    >
      <div className={styles.codeSection}>
        <CodeInputGroup
          count={smsCodeLength}
          resetVersion={resetVersion}
          isValid={isValidCode}
          disabled={isLoadRequest}
          onChangeInput={handleChangeCode}
          onComplete={handleCompleteCode}
          onExternalInvalid={(handler) => (codeInputGroupInvalidRef.current = handler)}
        />

        <div className={styles.statusRow} aria-live="polite" aria-busy={isLoadRequest}>
          <AnimatePresence mode="wait">
            {isLoadRequest ? (
              <motion.div
                key="loader"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <Loader view="primary" />
                <span className={styles.resendHint}>Проверяем код…</span>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {!isValidCode ? (
          <p className={styles.errorBanner} role="alert" aria-live="assertive">
            Неверный код. Проверьте цифры и попробуйте снова.
          </p>
        ) : null}

        {!online ? (
          <p className={styles.errorBanner} role="alert" aria-live="assertive">
            {AUTH_OFFLINE_MESSAGE}
          </p>
        ) : null}

        {checkTransportError ? (
          <p className={styles.errorBanner} role="alert" aria-live="assertive">
            {checkTransportError}
          </p>
        ) : null}

        {resendError ? (
          <p className={styles.errorBanner} role="alert" aria-live="assertive">
            {resendError}
          </p>
        ) : null}

        <div className={styles.resendBlock}>
          {channel === 'FLASHCALL' ? (
            <p className={styles.resendHint}>{getFlashcallFallbackHint()}</p>
          ) : null}

          <AnimatePresence mode="wait">
            <motion.div
              key={canRequest ? 'ready' : 'waiting'}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2 }}
            >
              <button
                type="button"
                className={classNames(
                  styles.resendButton,
                  !canRequest && styles.resendButtonWaiting,
                )}
                onClick={canRequest && sendPhase !== 'pending' ? handleTryRequestCode : undefined}
                disabled={!canRequest || sendPhase === 'pending' || !online}
                aria-live="polite"
              >
                {resendLabel}
              </button>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </CabinetAuthShell>
  );
};

export default SmsPage;
