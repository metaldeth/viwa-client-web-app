import { FC, FormEvent, useEffect, useState } from 'react';
import classNames from 'classnames';
import styles from './AuthPage.module.scss';
import CabinetAuthShell from '../../components/CabinetAuthShell';
import { ReactMaskOpts, useIMask } from 'react-imask';
import { PhoneValidation } from './types';
import { checkPhoneValidation } from './helpers';
import { useNavigate, useParams } from 'react-router-dom';
import { useAppDispatch } from '../../app/hooks/store';
import { sendCodeToPhoneThunk } from '../../state/auth/thunk';
import AuthMarketingSection from '../../components/AuthMarketingSection';
import PwaInstallPrompt from '../../components/PwaInstallPrompt';
import { useOnline } from '../../hooks/useOnline';
import {
  AUTH_OFFLINE_MESSAGE,
  buildSmsAuthPath,
  getSendCodeErrorMessage,
} from '../../utils/authSendCode';
import { clientDiag } from '../../utils/clientDiag';

const AuthPage: FC = () => {
  const dispatch = useAppDispatch();
  const isOnRequest = true;
  const navigate = useNavigate();
  const { machineSerial } = useParams();

  const { ref, unmaskedValue } = useIMask<HTMLInputElement, ReactMaskOpts>({
    mask: '+{7}(000)000-00-00',
  });

  const [phoneValidation, setPhoneValidation] = useState<PhoneValidation>({
    isValid: false,
    message: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const online = useOnline();

  useEffect(() => {
    setPhoneValidation(checkPhoneValidation(unmaskedValue));
  }, [unmaskedValue]);

  const handleSendCode = () => {
    if (!phoneValidation.isValid || isSubmitting) {
      return;
    }

    if (!online) {
      setSubmitError(AUTH_OFFLINE_MESSAGE);
      return;
    }

    if (isOnRequest) {
      setIsSubmitting(true);
      setSubmitError('');
      clientDiag('auth', 'send_code_submit', {
        phone: unmaskedValue,
        machineSerial: machineSerial ?? null,
        optimistic: false,
      });
      dispatch(sendCodeToPhoneThunk(unmaskedValue))
        .unwrap()
        .then((response) => {
          clientDiag('auth', 'navigated_code_entry', {
            phone: unmaskedValue,
            channel: response.channel,
          });
          navigate(
            buildSmsAuthPath(
              response.cooldownSeconds,
              unmaskedValue,
              response.channel,
              machineSerial,
            ),
          );
        })
        .catch((error: unknown) => {
          setSubmitError(getSendCodeErrorMessage(error));
          clientDiag(
            'auth',
            'send_code_rejected',
            { phone: unmaskedValue, error: getSendCodeErrorMessage(error) },
            'error',
          );
        })
        .finally(() => {
          setIsSubmitting(false);
        });
    } else {
      navigate(buildSmsAuthPath(10, unmaskedValue, 'FLASHCALL', machineSerial));
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handleSendCode();
  };

  const showValidationError = unmaskedValue.length > 0 && !phoneValidation.isValid;
  const statusMessage = online ? submitError : AUTH_OFFLINE_MESSAGE;

  return (
    <CabinetAuthShell
      mainLayout="scroll"
      title="Авторизация"
      description="Мы позвоним на указанный номер — введите 4 последние цифры входящего звонка"
    >
      <form className={styles.actions} onSubmit={handleSubmit} noValidate>
        <div className={styles.phoneField}>
          <label className={styles.phoneLabel} htmlFor="auth-phone-input">
            Введите номер телефона
          </label>
          <input
            ref={ref}
            id="auth-phone-input"
            className={classNames(styles.phoneInput, showValidationError && styles.invalid)}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+7"
            aria-invalid={showValidationError || undefined}
            aria-describedby={showValidationError ? 'auth-phone-error' : undefined}
          />
          <span
            id="auth-phone-error"
            className={styles.fieldHint}
            role={showValidationError ? 'alert' : undefined}
            aria-live="polite"
          >
            {showValidationError ? phoneValidation.message : '\u00a0'}
          </span>
        </div>

        {statusMessage ? (
          <p className={styles.errorBanner} role="alert" aria-live="assertive">
            {statusMessage}
          </p>
        ) : null}

        <button
          type="submit"
          className={styles.submitButton}
          disabled={!phoneValidation.isValid || isSubmitting || !online}
          aria-busy={isSubmitting}
        >
          {isSubmitting ? 'Отправляем запрос…' : submitError ? 'Повторить' : 'Подтвердить вход'}
        </button>

        <PwaInstallPrompt />
      </form>
      <AuthMarketingSection />
    </CabinetAuthShell>
  );
};

export default AuthPage;
